import assert from "node:assert/strict";
import test from "node:test";
import { stepNumberFormatDecimals } from "./sheets-find.ts";

test("stepNumberFormatDecimals increments and decrements cleanly", () => {
  assert.equal(stepNumberFormatDecimals("general", 1), "0.0");
  assert.equal(stepNumberFormatDecimals("general", -1), "0");
  assert.equal(stepNumberFormatDecimals('"$"#,##0.00', 1), '"$"#,##0.000');
  assert.equal(stepNumberFormatDecimals('"$"#,##0.00', -1), '"$"#,##0.0');
  assert.equal(stepNumberFormatDecimals('"$"#,##0', -1), '"$"#,##0');
  assert.equal(stepNumberFormatDecimals("0.00%", -1), "0.0%");
  assert.equal(stepNumberFormatDecimals("0%", 1), "0.0%");
  assert.equal(stepNumberFormatDecimals("0.00E+00", 1), "0.000E+00");
  assert.equal(stepNumberFormatDecimals("0.00E+00", -1), "0.0E+00");
});

test("stepNumberFormatDecimals leaves date and time formats unchanged", () => {
  for (const fmt of ["yyyy-mm-dd", "mm/dd/yyyy", "hh:mm:ss", "yyyy-mm-dd hh:mm"]) {
    assert.equal(stepNumberFormatDecimals(fmt, 1), fmt);
    assert.equal(stepNumberFormatDecimals(fmt, -1), fmt);
  }
});

test("stepNumberFormatDecimals preserves unquoted currency, accounting, and multi-section formats", () => {
  assert.equal(stepNumberFormatDecimals("$#,##0.00", 1), "$#,##0.000");
  assert.equal(stepNumberFormatDecimals("$#,##0.00", -1), "$#,##0.0");
  assert.equal(stepNumberFormatDecimals("$#,##0", -1), "$#,##0");
  assert.equal(stepNumberFormatDecimals("€#,##0.00", 1), "€#,##0.000");
  assert.equal(stepNumberFormatDecimals("€#,##0.00", -1), "€#,##0.0");
  assert.equal(stepNumberFormatDecimals("[$€-407] #,##0.00;[Red]-[$€-407] #,##0.00", 1), "[$€-407] #,##0.000;[Red]-[$€-407] #,##0.000");

  const multi = '$#,##0.00;($#,##0.00);"-"';
  assert.equal(stepNumberFormatDecimals(multi, 1), '$#,##0.000;($#,##0.000);"-"');
  assert.equal(stepNumberFormatDecimals(multi, -1), '$#,##0.0;($#,##0.0);"-"');
  assert.equal(stepNumberFormatDecimals('$#,##0.0;($#,##0.0);"-"', -1), '$#,##0;($#,##0);"-"');
  assert.equal(stepNumberFormatDecimals('$#,##0;($#,##0);"-"', 1), '$#,##0.0;($#,##0.0);"-"');

  const accounting = '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)';
  assert.equal(
    stepNumberFormatDecimals(accounting, 1),
    '_($* #,##0.000_);_($* (#,##0.000);_($* "-"??_);_(@_)',
  );
  assert.equal(
    stepNumberFormatDecimals(accounting, -1),
    '_($* #,##0.0_);_($* (#,##0.0);_($* "-"??_);_(@_)',
  );
  assert.equal(
    stepNumberFormatDecimals('_($* #,##0.0_);_($* (#,##0.0);_($* "-"??_);_(@_)', -1),
    '_($* #,##0_);_($* (#,##0);_($* "-"??_);_(@_)',
  );
});

test("decimal steps preserve optional digits, fractions and independent section precision", () => {
  for (const fmt of ["0.##", "#,##0.00##", "# ?/?", "0.0?"]) {
    assert.equal(stepNumberFormatDecimals(fmt, 1), fmt);
  }
  assert.equal(stepNumberFormatDecimals('0.00;[Red](0.0);"-";@', 1), '0.000;[Red](0.00);"-";@');
});
