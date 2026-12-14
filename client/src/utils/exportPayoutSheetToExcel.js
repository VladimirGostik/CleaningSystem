// client/src/utils/exportPayoutSheetToExcel.js
//
// Výplatný hárok na tlač: "Č. faktúry | objekt | Suma | Vyplatené".
// Jeden hárok na firmu, faktúry zoskupené podľa správcu. Do stĺpca "Vyplatené"
// sa píše rukou, preto sú riadky vyššie a hárok je nastavený na A4 na výšku.
//
// Používa ExcelJS, nie `xlsx`: komunitná verzia `xlsx` štýly buniek do súboru
// nezapisuje. ExcelJS sa načíta až pri exporte (dynamický import), aby
// nezväčšoval hlavný bundle.

const FONT = 'Arial';
const COLUMN_WIDTHS = [11, 47, 13, 18];
const HEADERS = ['Č. faktúry', '', 'Suma', 'Vyplatené'];
const HEADER_ALIGN = ['center', 'left', 'right', 'center'];

const ROW_HEIGHT = { title: 30, gap: 6, header: 21, group: 20, invoice: 19, spacer: 7 };

// Do tejto výšky (v bodoch) sa hárok zmestí na jednu A4 bez toho, aby bol po
// zmenšení nečitateľný. Dlhšie hárky sa tlačia na viac strán s opakovanou hlavičkou.
const MAX_ONE_PAGE_HEIGHT = 1030;

const BLACK_LINE = { style: 'thin', color: { argb: 'FF000000' } };
const GRAY_LINE = { style: 'thin', color: { argb: 'FF808080' } };
const GRID = { top: GRAY_LINE, bottom: GRAY_LINE, left: GRAY_LINE, right: GRAY_LINE };
const BOX = { top: BLACK_LINE, bottom: BLACK_LINE, left: BLACK_LINE, right: BLACK_LINE };

const solidFill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const HEADER_FILL = solidFill('FFD9D9D9');
const GROUP_FILL = solidFill('FFEFEFEF');

// Názov hárku v Exceli: max. 31 znakov, bez * ? : \ / [ ] a v zošite jedinečný.
const safeSheetName = (name, usedNames) => {
  const base = String(name || 'Hárok').replace(/[*?:\\/[\]]/g, ' ').trim().substring(0, 31) || 'Hárok';
  let candidate = base;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`;
    candidate = base.substring(0, 31 - suffix.length) + suffix;
    counter += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
};

// Číslo faktúry ukladáme ako číslo, ak to číslo je – inak ostane text.
const toInvoiceNumber = (value) => {
  const text = String(value ?? '').trim();
  return /^\d+$/.test(text) ? Number(text) : text;
};

const toAmount = (value) => Math.round((Number(value) || 0) * 100) / 100;

const addSheet = (workbook, sheet, usedNames) => {
  const worksheet = workbook.addWorksheet(safeSheetName(sheet.name, usedNames), {
    views: [{ showGridLines: false }],
  });
  worksheet.columns = COLUMN_WIDTHS.map((width) => ({ width }));

  let totalHeight = 0;
  const addRow = (values, height) => {
    const row = worksheet.addRow(values);
    row.height = height;
    totalHeight += height;
    for (let col = 1; col <= 4; col += 1) {
      const cell = row.getCell(col);
      cell.font = { name: FONT, size: 11 };
      cell.alignment = { vertical: 'middle' };
    }
    return row;
  };

  // Nadpis: názov firmy + mesiac/rok
  const titleRow = addRow([sheet.title], ROW_HEIGHT.title);
  worksheet.mergeCells(titleRow.number, 1, titleRow.number, 4);
  titleRow.getCell(1).font = { name: FONT, size: 15, bold: true };
  titleRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

  addRow([], ROW_HEIGHT.gap);

  // Hlavička tabuľky
  const headerRow = addRow(HEADERS, ROW_HEIGHT.header);
  HEADER_ALIGN.forEach((horizontal, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.font = { name: FONT, size: 10, bold: true };
    cell.fill = HEADER_FILL;
    cell.border = BOX;
    cell.alignment = { horizontal, vertical: 'middle', indent: horizontal === 'center' ? 0 : 1 };
  });

  (sheet.groups || []).forEach((group, groupIndex) => {
    if (groupIndex > 0) addRow([], ROW_HEIGHT.spacer);

    // Riadok správcu – sivý pruh cez celú šírku, bez zvislých čiar vnútri
    const groupRow = addRow(['', String(group.name || '').trim()], ROW_HEIGHT.group);
    for (let col = 1; col <= 4; col += 1) {
      const cell = groupRow.getCell(col);
      cell.fill = GROUP_FILL;
      cell.border = {
        top: BLACK_LINE,
        bottom: BLACK_LINE,
        ...(col === 1 ? { left: BLACK_LINE } : {}),
        ...(col === 4 ? { right: BLACK_LINE } : {}),
      };
    }
    groupRow.getCell(2).font = { name: FONT, size: 11, bold: true };
    groupRow.getCell(2).alignment = { horizontal: 'left', vertical: 'middle' };

    // Riadky faktúr
    (group.rows || []).forEach((item) => {
      const row = addRow(
        [toInvoiceNumber(item.number), String(item.name || '').trim(), toAmount(item.amount), ''],
        ROW_HEIGHT.invoice
      );
      for (let col = 1; col <= 4; col += 1) row.getCell(col).border = GRID;
      row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
      row.getCell(3).alignment = { horizontal: 'right', vertical: 'middle', indent: 1 };
      row.getCell(3).numFmt = '#,##0.00';
    });
  });

  // Tlač: A4 na výšku, na šírku jednej strany, vycentrované
  worksheet.pageSetup = {
    paperSize: 9,
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: totalHeight <= MAX_ONE_PAGE_HEIGHT ? 1 : 0,
    horizontalCentered: true,
    margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.5, header: 0.3, footer: 0.3 },
    printArea: `A1:D${worksheet.rowCount}`,
    printTitlesRow: `${headerRow.number}:${headerRow.number}`,
  };

  return worksheet;
};

/**
 * Zostaví zošit s výplatnými hárkami.
 *
 * @param {Array<{name: string, title: string, groups: Array<{name: string, rows: Array<{number: string|number, name: string, amount: number}>}>}>} sheets
 * @returns {Promise<import('exceljs').Workbook>}
 */
export const buildPayoutWorkbook = async (sheets) => {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const usedNames = new Set();
  (sheets || []).forEach((sheet) => addSheet(workbook, sheet, usedNames));
  return workbook;
};

/**
 * Zostaví zošit a stiahne ho v prehliadači ako .xlsx.
 */
export const exportPayoutSheetsToExcel = async (sheets, fileName) => {
  const workbook = await buildPayoutWorkbook(sheets);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
