"""Check detailing exports: python3 -I tools/check_exports.py tests/shots/exports
Each DXF must load and audit cleanly in ezdxf and carry the border text; each PDF must open in pypdf,
hold one page and show the border text. Needs: pip install ezdxf pypdf (development only)."""
import sys, os, glob
import ezdxf
from ezdxf import recover
from pypdf import PdfReader

BORDER = 'ACIP T.I.P. QC SC'
d = sys.argv[1] if len(sys.argv) > 1 else 'tests/shots/exports'
fails = 0
for f in sorted(glob.glob(os.path.join(d, '*.dxf'))):
    doc, auditor = recover.readfile(f)
    msp = doc.modelspace()
    kinds = {}
    for e in msp:
        kinds[e.dxftype()] = kinds.get(e.dxftype(), 0) + 1
    border = [e for e in msp.query('TEXT') if e.dxf.text == BORDER]
    errs = len(auditor.errors)
    bad = errs or not border or kinds.get('TEXT', 0) < 5 or (kinds.get('POLYLINE', 0) + kinds.get('LINE', 0)) < 10
    fails += bool(bad)
    print(('FAIL ' if bad else 'ok   ') + os.path.basename(f), doc.dxfversion, 'audit errors', errs, 'border', len(border), dict(sorted(kinds.items())))
for f in sorted(glob.glob(os.path.join(d, '*.pdf'))):
    r = PdfReader(f, strict=True)
    txt = r.pages[0].extract_text() or ''
    bad = len(r.pages) != 1 or BORDER not in txt or len(txt) < 60
    fails += bool(bad)
    print(('FAIL ' if bad else 'ok   ') + os.path.basename(f), 'pages', len(r.pages), 'chars', len(txt))
print('failed:', fails)
sys.exit(1 if fails else 0)
