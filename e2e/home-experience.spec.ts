import { expect, test } from "@playwright/test";

const catalogueFixture = {
  movies: [
    {
      id: "home-film-1",
      slug: "home-featured-film",
      titleEn: "The Featured Story",
      titleTa: "முன்னிலைக் கதை",
      descriptionEn: "A featured story from the currently listed catalogue.",
      descriptionTa: "தற்போதைய திரைப்படத் தொகுப்பிலிருந்து ஒரு சிறப்புக் கதை.",
      posterUrl: "/nexafilm-logo.svg",
      backdropUrl: "/nexafilm-logo.svg",
      language: "ta",
      releaseYear: 2026,
      runtimeMinutes: 124,
      genre: "Drama",
      isFeatured: true,
    },
    {
      id: "home-film-2",
      slug: "home-second-film",
      titleEn: "Another Story",
      titleTa: "மற்றொரு கதை",
      descriptionEn: "Another catalogue title.",
      descriptionTa: "மற்றொரு திரைப்படம்.",
      posterUrl: "/nexafilm-logo.svg",
      backdropUrl: "/nexafilm-logo.svg",
      language: "en",
      releaseYear: 2025,
      runtimeMinutes: 108,
      genre: "Drama",
      isFeatured: false,
    },
  ],
  genres: [{ name: "Drama", slug: "drama" }],
};

test("home experience presents a territory-filtered featured story and responsive poster rail", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    window.localStorage.setItem("nexafilm-language", "ta");
  });
  await page.route("**/api/movies*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(catalogueFixture),
    }),
  );

  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: "முன்னிலைக் கதை" })).toBeVisible();
  await expect(page.getByRole("link", { name: "திரைப்படங்களைப் பாருங்கள்" })).toHaveAttribute("href", "/movies");
  await expect(page.getByRole("link", { name: "கணக்கை உருவாக்கு" })).toHaveAttribute("href", "/auth/register");
  await expect(page.getByRole("heading", { level: 2, name: "மனதில் நிற்கும் கதைகள்." })).toBeVisible();
  await expect(page.locator(".home-film-card")).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await expect(page.locator(".home-hero__art")).toBeHidden();
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.locator(".home-hero__art")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open navigation menu" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Primary navigation" })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await page.setViewportSize({ width: 1440, height: 960 });
  await expect(page.locator(".home-hero__art")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open navigation menu" })).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Primary navigation" })).toBeVisible();
  await expect(page.locator(".home-film-card")).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await page.emulateMedia({ reducedMotion: "reduce" });
  const transitionDuration = await page.locator(".home-film-card__poster img").first().evaluate(
    (element) => getComputedStyle(element).transitionDuration,
  );
  expect(transitionDuration).toBe("0s");
});

test("home experience keeps the cinematic brand fallback when no catalogue titles are returned", async ({ page }) => {
  await page.route("**/api/movies*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ movies: [], genres: [] }),
    }),
  );

  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: "A world of cinema, in every language." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Explore the Catalogue" })).toHaveAttribute("href", "/movies");
  await expect(page.getByText("There are no titles to show here right now. Explore the catalogue for the latest availability.")).toBeVisible();
  await expect(page.locator(".home-film-card")).toHaveCount(0);
});
