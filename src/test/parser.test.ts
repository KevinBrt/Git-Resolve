import * as assert from "assert";
import { parseConflictFile, resolveBlock } from "../parser";

suite("parser", () => {
  test("returns no conflicts for a clean file", () => {
    const result = parseConflictFile("const a = 1;\nconst b = 2;\n");
    assert.strictEqual(result.hasConflicts, false);
    assert.strictEqual(result.blocks.length, 0);
    assert.strictEqual(result.lines.length, 3);
  });

  test("parses a basic 2-way conflict", () => {
    const src = [
      "before",
      "<<<<<<< HEAD",
      "ours-1",
      "ours-2",
      "=======",
      "theirs-1",
      ">>>>>>> feature",
      "after",
    ].join("\n");

    const result = parseConflictFile(src);
    assert.strictEqual(result.hasConflicts, true);
    assert.strictEqual(result.blocks.length, 1);

    const block = result.blocks[0];
    assert.strictEqual(block.oursLabel, "HEAD");
    assert.strictEqual(block.theirsLabel, "feature");
    assert.deepStrictEqual(block.ours, ["ours-1", "ours-2"]);
    assert.deepStrictEqual(block.theirs, ["theirs-1"]);
    assert.strictEqual(block.base, undefined);
    assert.strictEqual(block.markerOursLine, 1);
    assert.strictEqual(block.markerSepLine, 4);
    assert.strictEqual(block.markerTheirsLine, 6);
  });

  test("parses a diff3 (base) conflict", () => {
    const src = [
      "<<<<<<< HEAD",
      "ours",
      "||||||| merged common ancestors",
      "base-a",
      "base-b",
      "=======",
      "theirs",
      ">>>>>>> topic",
    ].join("\n");

    const result = parseConflictFile(src);
    const block = result.blocks[0];
    assert.strictEqual(block.baseLabel, "merged common ancestors");
    assert.deepStrictEqual(block.base, ["base-a", "base-b"]);
    assert.deepStrictEqual(block.ours, ["ours"]);
    assert.deepStrictEqual(block.theirs, ["theirs"]);
  });

  test("parses multiple conflicts in one file", () => {
    const src = [
      "<<<<<<< HEAD",
      "a-ours",
      "=======",
      "a-theirs",
      ">>>>>>> x",
      "middle",
      "<<<<<<< HEAD",
      "b-ours",
      "=======",
      "b-theirs",
      ">>>>>>> y",
    ].join("\n");

    const result = parseConflictFile(src);
    assert.strictEqual(result.blocks.length, 2);
    assert.strictEqual(result.blocks[0].theirsLabel, "x");
    assert.strictEqual(result.blocks[1].theirsLabel, "y");
    assert.deepStrictEqual(result.blocks[0].ours, ["a-ours"]);
    assert.deepStrictEqual(result.blocks[1].theirs, ["b-theirs"]);
  });

  test("trims labels with extra whitespace", () => {
    const src = [
      "<<<<<<< HEAD   (feature/x)  ",
      "o",
      "=======",
      "t",
      ">>>>>>>   main  ",
    ].join("\n");

    const block = parseConflictFile(src).blocks[0];
    assert.strictEqual(block.oursLabel, "HEAD   (feature/x)");
    assert.strictEqual(block.theirsLabel, "main");
  });

  test("tags every line by its block role", () => {
    const src = [
      "keep",
      "<<<<<<< HEAD",
      "o",
      "=======",
      "t",
      ">>>>>>> x",
    ].join("\n");

    const lines = parseConflictFile(src).lines;
    assert.strictEqual(lines[0].type, "normal");
    assert.strictEqual(lines[1].type, "marker-ours");
    assert.strictEqual(lines[2].type, "ours");
    assert.strictEqual(lines[3].type, "marker-sep");
    assert.strictEqual(lines[4].type, "theirs");
    assert.strictEqual(lines[5].type, "marker-theirs");
  });
});

suite("resolveBlock", () => {
  test("replaces a single block with provided lines", () => {
    const src = [
      "top",
      "<<<<<<< HEAD",
      "o",
      "=======",
      "t",
      ">>>>>>> x",
      "bottom",
    ].join("\n");
    const { lines } = parseConflictFile(src);
    const out = resolveBlock(lines, 0, ["resolved"]);
    assert.strictEqual(out, ["top", "resolved", "bottom"].join("\n"));
  });

  test("leaves other blocks untouched", () => {
    const src = [
      "<<<<<<< HEAD",
      "a-ours",
      "=======",
      "a-theirs",
      ">>>>>>> x",
      "mid",
      "<<<<<<< HEAD",
      "b-ours",
      "=======",
      "b-theirs",
      ">>>>>>> y",
    ].join("\n");
    const { lines } = parseConflictFile(src);
    const out = resolveBlock(lines, 1, ["B"]);
    assert.strictEqual(
      out,
      [
        "<<<<<<< HEAD",
        "a-ours",
        "=======",
        "a-theirs",
        ">>>>>>> x",
        "mid",
        "B",
      ].join("\n"),
    );
  });

  test("returns the file unchanged when the blockIndex is unknown", () => {
    const src = "just a line\nand another\n";
    const { lines } = parseConflictFile(src);
    const out = resolveBlock(lines, 42, ["whatever"]);
    assert.strictEqual(out, "just a line\nand another\n");
  });
});
