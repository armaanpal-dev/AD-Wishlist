import assert from "node:assert/strict";
import test from "node:test";
import { inflateRawSync } from "node:zlib";
import { spreadsheet } from "../app/utils/spreadsheet.server.js";

test("Excel export produces an OOXML ZIP with safe text and exact monetary strings", () => {
  const bytes = spreadsheet([["Product", "Amount"], ["=1+1", "12345678901234.123456"], ['Dress <red> & "silk"', "مرحبا"]]);
  const files = {}; let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const size = bytes.readUInt32LE(offset + 18), nameLength = bytes.readUInt16LE(offset + 26), extraLength = bytes.readUInt16LE(offset + 28);
    const name = bytes.subarray(offset + 30, offset + 30 + nameLength).toString();
    const start = offset + 30 + nameLength + extraLength;
    files[name] = inflateRawSync(bytes.subarray(start, start + size)).toString(); offset = start + size;
  }
  assert.equal(Object.keys(files).length, 5); assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
  assert.match(files["xl/worksheets/sheet1.xml"], /t="inlineStr"/);
  assert.match(files["xl/worksheets/sheet1.xml"], /12345678901234.123456/);
  assert.match(files["xl/worksheets/sheet1.xml"], /Dress &lt;red&gt; &amp; &quot;silk&quot;/);
  assert.match(files["xl/worksheets/sheet1.xml"], /مرحبا/); assert.doesNotMatch(files["xl/worksheets/sheet1.xml"], /<f>/);
  assert.match(files["xl/_rels/workbook.xml.rels"], /Target="worksheets\/sheet1.xml"/);
});

test("Excel limits fail explicitly instead of truncating cells", () => {
  assert.throws(() => spreadsheet([["x".repeat(32768)]]), error => error.status === 400);
  assert.throws(() => spreadsheet([Array(16385).fill("")]), error => error.status === 400);
});
