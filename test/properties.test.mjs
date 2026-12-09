import test from "node:test";
import assert from "node:assert/strict";

const { PROPERTIES } = await import("../apps/shared/properties.js");

test("les identifiants et cases du plateau sont uniques", () => {
  const ids = PROPERTIES.map((property) => property.id);
  const tiles = PROPERTIES.map((property) => property.tile);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(tiles).size, tiles.length);
});

test("les cases restent dans le plateau de 40 cases", () => {
  for (const property of PROPERTIES) {
    assert.ok(
      Number.isInteger(property.tile) && property.tile >= 0 && property.tile < 40,
      `Case hors plateau : ${property.id} (${property.tile})`
    );
  }
});

test("les terrains ont six loyers et un coût de construction", () => {
  const streets = PROPERTIES.filter((property) => property.type !== "station" && property.type !== "utility");
  for (const street of streets) {
    assert.equal(street.rents.length, 6, `Loyers invalides : ${street.id}`);
    assert.ok(street.houseCost > 0, `Coût de construction manquant : ${street.id}`);
  }
});

test("les ports ont quatre loyers et les compagnies deux", () => {
  for (const property of PROPERTIES) {
    if (property.type === "station")
      assert.equal(property.rents.length, 4, `Loyers invalides : ${property.id}`);
    if (property.type === "utility")
      assert.equal(property.rents.length, 2, `Loyers invalides : ${property.id}`);
  }
  assert.equal(PROPERTIES.filter((property) => property.type === "station").length, 4);
  assert.equal(PROPERTIES.filter((property) => property.type === "utility").length, 2);
});

test("les loyers sont croissants et les prix positifs", () => {
  for (const property of PROPERTIES) {
    assert.ok(property.price > 0, `Prix invalide : ${property.id}`);
    const rents = property.rents.slice().sort((a, b) => a - b);
    assert.deepEqual(property.rents, rents, `Loyers non croissants : ${property.id}`);
  }
});
