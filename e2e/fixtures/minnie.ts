import type { Tree } from "../../src/tree/types";

/** Where fixture photos are requested from; e2e/support/scene.ts answers these with a generated test image. */
export const FIXTURE_PHOTO_PREFIX = "/fixture-photos/";

const photo = (position: number, message: string, signature: string | null, date: string) => ({
  id: `minnie-${position}`,
  position,
  thumbUrl: `${FIXTURE_PHOTO_PREFIX}${position}.png`,
  fullUrl: `${FIXTURE_PHOTO_PREFIX}${position}.png`,
  message,
  signature,
  date,
});

/**
 * A made-up 18-photo tree with the same shapes of back text as a real one
 * (the real family trees live only in the database). Mostly a one-line message
 * with a signature; 8 and 10 keep a hand-written signature inside the message,
 * as the imported family tree does. Listed in reverse on purpose: rendering
 * must order by position.
 */
export const minnieTree: Tree = {
  slug: "minnie",
  name: null,
  preset: "classic",
  photos: [
    photo(18, "Sample message 18\nover two lines", "Tester", "2023-12-16"),
    photo(17, "Sample message 17", "Tester", "2023-12-17"),
    photo(16, "Sample message 16\nover\nthree lines", "Tester", "2023-12-18"),
    photo(15, "Sample message 15", "Tester", "2023-12-19"),
    photo(14, "Sample message 14", "Tester", "2023-12-20"),
    photo(13, "Sample message 13", "Tester", "2023-12-21"),
    photo(12, "Sample message 12", "Tester", "2023-12-22"),
    photo(11, "Sample message 11", "Tester", "2023-12-23"),
    photo(10, "Sample message 10, signed inline -- Casey", null, "2023-12-24"),
    photo(9, "Sample message 9\nover\nthree lines", "Tester", "2023-12-25"),
    photo(8, "Sample message 8\nover three lines\nsigned by hand\n  -- Robin", null, "2023-12-25"),
    photo(7, "Sample message 7", "Tester", "2023-12-24"),
    photo(6, "Sample message 6", "Tester", "2023-12-23"),
    photo(5, "Sample message 5", "Tester", "2023-12-22"),
    photo(4, "Sample message 4", "Tester", "2023-12-21"),
    photo(3, "Sample message 3", "Tester", "2023-12-20"),
    photo(2, "Sample message 2", "Tester", "2023-12-24"),
    photo(1, "Sample message 1.", "Alex", "2023-12-25"),
  ],
};
