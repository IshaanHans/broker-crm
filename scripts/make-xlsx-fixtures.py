# Builds the Excel test files: data/leads.xlsx (the example leads as a workbook) and
# shared/fixtures/edge-*.xlsx (awkward cases for shared/xlsx.ts).
#
# Needs Python with openpyxl, which is not a project dependency:
#   python3 -m venv .venv-xlsx && .venv-xlsx/bin/pip install openpyxl
#   .venv-xlsx/bin/python scripts/make-xlsx-fixtures.py
#
# openpyxl stores text inside each cell; Excel keeps it in a shared list and saves the last result
# next to each formula. The edge file is rewritten that way afterwards, so both layouts are tested.
import csv, sys, datetime
from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from openpyxl.utils.datetime import CALENDAR_MAC_1904

src, out_leads, out_edge = 'data/leads.csv', 'data/leads.xlsx', 'shared/fixtures/edge.xlsx'

# 1. The 120 example leads, typed the way a person's spreadsheet would be.
DATES = {'Date Created', 'Status Changed Date', 'Signed Date'}
NUMS = {'Annual Revenue (AUD)', '# of Employees', 'Premium (AUD)'}
wb = Workbook(); ws = wb.active; ws.title = 'Leads'
with open(src, newline='', encoding='utf-8') as f:
    rows = list(csv.reader(f))
header = rows[0]
ws.append(header)
for c in ws[1]: c.font = Font(bold=True)
for r in rows[1:]:
    vals = []
    for h, v in zip(header, r):
        if v == '': vals.append(None)
        elif h in DATES: vals.append(datetime.date.fromisoformat(v))
        elif h in NUMS: vals.append(int(v) if v.isdigit() else float(v))
        else: vals.append(v)
    ws.append(vals)
for row in ws.iter_rows(min_row=2):
    for c in row:
        if isinstance(c.value, datetime.date): c.number_format = 'd/mm/yyyy'
ws.freeze_panes = 'A2'
wb.save(out_leads)

# 2. Awkward cases.
wb = Workbook()
hidden = wb.active; hidden.title = 'Notes'; hidden['A1'] = 'hidden sheet: should be skipped'; hidden.sheet_state = 'hidden'
ws = wb.create_sheet('Data')
ws.append(['Text', 'Number', 'Date', 'Bool', 'Formula'])
ws.append(['Smith, Jones & "Partners" <Pty> Ltd', 6300, datetime.date(2026, 1, 15), True, '=0.1+0.2'])
ws.append([CellRichText([TextBlock(InlineFont(b=True), 'Bold'), ' and plain']), 164000.0, datetime.date(1900, 3, 1), False, '="a"&"b"'])
ws.append([None, None, None, None, None])  # blank row
ws['C2'].number_format = 'd/mm/yyyy'; ws['C3'].number_format = '[$-409]mmmm d, yyyy;@'
ws['A6'] = 'Café ✓ 😀'; ws['D6'] = 12.5; ws['B6'] = 0.1  # gap in columns, row after a blank row
wb.save(out_edge.replace('.xlsx', '-1900.xlsx'))

wb = Workbook(); ws = wb.active; ws.title = 'Mac'
wb.epoch = CALENDAR_MAC_1904
ws.append(['Date']); ws.append([datetime.date(2026, 1, 15)]); ws['A2'].number_format = 'yyyy-mm-dd'
wb.save(out_edge.replace('.xlsx', '-1904.xlsx'))

# 3. Rewrite edge-1900.xlsx the way Excel saves a workbook.
import re, zipfile, shutil
path = 'shared/fixtures/edge-1900.xlsx'; tmp = path + '.tmp'
NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
strings = []
def to_shared(m):
    attrs, inner = m.group(1), m.group(2)
    strings.append(inner)
    return f'<c{attrs} t="s"><v>{len(strings) - 1}</v></c>'
with zipfile.ZipFile(path) as zin:
    items = [(i, zin.read(i.filename)) for i in zin.infolist()]
out = []
for item, data in items:
    if item.filename == 'xl/worksheets/sheet2.xml':
        s = data.decode()
        s = re.sub(r'<c([^>]*?) t="inlineStr"><is>(.*?)</is></c>', to_shared, s)
        s = s.replace('<c r="E2"><f>0.1+0.2</f><v /></c>', '<c r="E2"><f>0.1+0.2</f><v>0.30000000000000004</v></c>')
        s = s.replace('<c r="E3"><f>"a"&amp;"b"</f><v /></c>', '<c r="E3" t="str"><f>"a"&amp;"b"</f><v>ab</v></c>')
        assert 'inlineStr' not in s and '0.30000000000000004' in s and '<v>ab</v>' in s
        data = s.encode()
    elif item.filename == '[Content_Types].xml':
        data = data.decode().replace('</Types>', '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>').encode()
    elif item.filename == 'xl/_rels/workbook.xml.rels':
        data = data.decode().replace('</Relationships>', '<Relationship Id="rIdSS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>').encode()
    out.append((item, data))
# A phonetic guide on one string: shown above the text in Japanese Excel, not part of the value.
strings.append('<t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh><phoneticPr fontId="1"/>')
sst = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="{NS}" count="{len(strings)}" uniqueCount="{len(strings)}">' + ''.join(f'<si>{x}</si>' for x in strings) + '</sst>'
with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as zout:
    for item, data in out:
        if item.filename == 'xl/worksheets/sheet2.xml':
            # put the phonetic string in A7
            data = data.decode().replace('</sheetData>', f'<row r="7"><c r="A7" t="s"><v>{len(strings) - 1}</v></c></row></sheetData>').encode()
        zout.writestr(item, data)
    zout.writestr('xl/sharedStrings.xml', sst)
shutil.move(tmp, path); print('Wrote data/leads.xlsx and shared/fixtures/edge-1900.xlsx, edge-1904.xlsx')
