#!/usr/bin/env python3
"""Build data/steel-shapes.csv from the AISC Shapes Database v16.0 workbook.

Usage:  python3 -I tools/aisc_shapes.py SHAPE160.xlsx data/steel-shapes.csv > new.csv
        (the second argument is the current table; its W, S, C and L rows are kept as they are)

Needs openpyxl. The workbook is AISC's free "AISC Shapes Database v16.0" (aisc.org), metric columns.

Rules
- W, S, C and L rows already in the table are kept unchanged, with their Gillesania appendix names
  (they agree with v16.0 within 2 %, rounding only). The AISC metric label is added in aisc_si.
- W shapes new in v16.0 get a name by the same rule as the book: nominal depth (in) x 25, and
  mass = ceil(lb/ft x 1.488).
- HSS, round HSS (type HSSR) and pipe take the AISC values. Names keep the rule of tools/hollow-shapes.mjs
  (rectangular: H and B in mm rounded, nominal wall in mm to 3 figures; round: D to 4 figures and wall
  to 2 figures; pipe: PIPE + metric nominal size + STD/XS/XXS). A row of the old table that v16.0 no
  longer lists is kept.
- M, HP, MC, WT, MT and ST use the AISC metric label with a lower-case x.
- 2L: 2 + the single-angle name + (x gap in mm, AISC metric figure) + LLBB / SLBB. d is the back-to-back
  (connected) leg, b the outstanding leg, x the single angle's centroid distance from the back of the
  connected leg (x̄ for shear lag), gap the spacing in mm, legs = LLBB, SLBB or EQ, J = twice the single angle's,
  ri = rz of one angle, rib = r of one angle about its own axis parallel to the connected leg (Sec. 505.6).
- L rows also get Iw and Sw (major principal axis; Sw the least of SwA, SwB, SwC).
Column meanings follow data/steel-shapes.csv: bf_2tf holds b/t for C, MC, L, 2L and HSS walls; h_tw holds
h/t for HSS walls, D/t for round HSS and pipe, and d/tw (stem) for tees. t is the design wall for HSS and pipe.
Units: A mm2, lengths mm, I 1e6 mm4, S and Z 1e3 mm3, J 1e3 mm4, Cw 1e9 mm6, W kg/m.
"""
import csv, math, sys
import openpyxl

HEAD = ('designation,type,us_name,W,A,d,bf,tw,tf,kdes,k1,bf_2tf,h_tw,Ix,Zx,Sx,rx,Iy,Zy,Sy,ry,J,Cw,rts,ho,'
        'x,eo,xp,b,t,y,yp,Iz,rz,Sz,tan_a,aisc_si,ro,H,gap,legs,ri,rib,Iw,Sw').split(',')
ORDER = ['W', 'M', 'S', 'HP', 'C', 'MC', 'L', 'WT', 'MT', 'ST', '2L', 'HSS', 'HSSR', 'PIPE']
SAME = ['W', 'A', 'd', 'bf', 'tw', 'tf', 'kdes', 'k1', 'Ix', 'Zx', 'Sx', 'rx', 'Iy', 'Zy', 'Sy', 'ry', 'J', 'Cw', 'rts', 'ho',
        'x', 'eo', 'xp', 'b', 't', 'y', 'yp', 'Iz', 'rz', 'Sz', 'ro', 'H']
IN = 25.4


def load(path):
    ws = openpyxl.load_workbook(path, data_only=True, read_only=True)['Database v16.0']
    rows = ws.iter_rows(values_only=True)
    h = next(rows)
    i0 = h.index('EDI_Std_Nomenclature', 5)
    clean = lambda v: None if v in ('–', '-', '', None) else v
    out = []
    for r in rows:
        if not r[0]:
            continue
        us = {h[i]: clean(r[i]) for i in range(1, i0)}
        si = {h[i]: clean(r[i]) for i in range(i0, len(h))}
        out.append((r[0], us, si))
    return out


def fmt(v):
    if v is None or v == '':
        return ''
    if isinstance(v, str):
        return v
    if float(v).is_integer():
        return str(int(v))
    return ('%.6g' % v)


def g(x, n):
    return '%.*g' % (n, x)


def main(xlsx, old_csv):
    db = load(xlsx)
    old = list(csv.DictReader(open(old_csv, newline='')))
    old_by_us = {(r['us_name'] or '').upper(): r for r in old}
    singles = {}  # single angle US label -> (name, row si)
    out = {t: [] for t in ORDER}
    seen_us = set()
    for typ, us, si in db:
        label = us['AISC_Manual_Label']
        U = label.upper()
        o = {k: si.get(k) for k in SAME}
        o['aisc_si'] = si['AISC_Manual_Label'].replace('X', 'x')
        o['us_name'] = label
        o['tan_a'] = si.get('tan(α)')
        if typ == 'HSS' and us.get('OD'):
            typ = 'HSSR'
        o['type'] = typ
        if typ in ('W', 'S', 'C', 'L') and U in old_by_us:
            r = dict(old_by_us[U])
            r.update(aisc_si=o['aisc_si'], ro=si.get('ro'), H=si.get('H'))
            if typ == 'L':
                r['legs'] = ''
                sw = [si.get(k) for k in ('SwA', 'SwB', 'SwC') if si.get(k)]
                r.update(Iw=si.get('Iw'), Sw=min(sw) if sw else None)
                singles[U] = (r['designation'], si)
            seen_us.add(U)
            out[typ].append(r)
            continue
        if typ in ('W', 'S', 'C', 'L'):
            if typ != 'W':
                raise SystemExit('new %s shape %s: no naming rule' % (typ, label))
            dn, lb = label[1:].upper().split('X')
            o['designation'] = 'W%dx%d' % (round(float(dn) * 25), math.ceil(float(lb) * 1.488 - 1e-9))
            o['bf_2tf'], o['h_tw'] = si.get('bf/2tf'), si.get('h/tw')
        elif typ in ('M', 'HP'):
            o['designation'] = o['aisc_si']
            o['bf_2tf'], o['h_tw'] = si.get('bf/2tf'), si.get('h/tw')
        elif typ == 'MC':
            o['designation'] = o['aisc_si']
            o['bf_2tf'], o['h_tw'] = si.get('b/t'), si.get('h/tw')
        elif typ in ('WT', 'MT', 'ST'):
            o['designation'] = o['aisc_si']
            o['bf_2tf'], o['h_tw'] = si.get('bf/2tf'), si.get('D/t')
        elif typ == 'HSS':
            H, B, tn = us['Ht'], us['B'], round(us['tnom'] * 16) / 16   # the database rounds 3/16 to 0.188
            o['designation'] = old_by_us[U]['designation'] if U in old_by_us else 'HSS%dx%dx%s' % (round(H * IN), round(B * IN), g(tn * IN, 3))
            o.update(d=si['Ht'], bf=si['B'], tw=si['tdes'], tf=si['tdes'], t=si['tdes'], bf_2tf=si.get('b/tdes'), h_tw=si.get('h/tdes'), b=None)
        elif typ in ('HSSR', 'PIPE'):
            D, tn = us['OD'], us['tnom']
            if U in old_by_us:
                o['designation'] = old_by_us[U]['designation']
            elif typ == 'HSSR':
                o['designation'] = 'HSS%sx%s' % (g(D * IN, 4), g(tn * IN, 2))
            else:
                o['designation'] = 'PIPE' + si['AISC_Manual_Label'][4:]
            o.update(d=si['OD'], bf=si['OD'], tw=si['tdes'], tf=si['tdes'], t=si['tdes'], bf_2tf=si.get('D/t'), h_tw=si.get('D/t'))
        elif typ == '2L':
            legs = 'LLBB' if U.endswith('LLBB') else 'SLBB' if U.endswith('SLBB') else 'EQ'
            body = U[1:-4] if legs != 'EQ' else U[1:]
            gap_in, base = 0.0, body
            if body not in singles:
                base, gtok = body.rsplit('X', 1)
                gap_in = sum(float(p.split('/')[0]) / float(p.split('/')[1]) if '/' in p else float(p) for p in gtok.split('-'))
            name, L = singles[base]
            msi = si['AISC_Manual_Label'].upper()
            mbody = msi[:-4] if legs != 'EQ' else msi
            gap_tok = mbody.rsplit('X', 1)[1] if gap_in else ''
            o['designation'] = '2' + name + ('x' + gap_tok if gap_tok else '') + (legs if legs != 'EQ' else '')
            long_, short_ = L['b'], L['d']
            conn, outl = (long_, short_) if legs != 'SLBB' else (short_, long_)
            o.update(d=conn, bf=None, b=outl, x=L['x'] if legs != 'SLBB' else L['y'], bf_2tf=si.get('b/t'), h_tw=None,
                     gap=round(gap_in * IN, 2), legs=legs, Iz=None, rz=None, Sz=None, tan_a=None,
                     J=2 * L['J'], ri=L['rz'], rib=L['ry'] if legs != 'SLBB' else L['rx'])
        out[typ].append(o)
    # Rows of the old table that v16.0 does not list (kept so saved problems still open).
    for r in old:
        if (r['us_name'] or '').upper() not in seen_us and r['type'] in ('W', 'S', 'C', 'L'):
            raise SystemExit('old row %s is not in v16.0' % r['designation'])
    dbus = {us['AISC_Manual_Label'].upper() for _, us, _ in db}
    for r in old:
        if r['type'] in ('HSS', 'HSSR', 'PIPE') and (r['us_name'] or '').upper() not in dbus:
            r = dict(r); r['legs'] = ''
            out[r['type']].append(r)
            print('kept (not in v16.0): ' + r['designation'], file=sys.stderr)
    names = {}
    w = csv.writer(sys.stdout, lineterminator='\n')
    w.writerow(HEAD)
    for t in ORDER:
        for o in out[t]:
            n = o['designation']
            if n in names:
                raise SystemExit('duplicate name %s (%s and %s)' % (n, names[n], o['us_name']))
            names[n] = o['us_name']
            w.writerow([fmt(o.get(k)) for k in HEAD])
    print('%d shapes: %s' % (len(names), ', '.join('%s %d' % (t, len(out[t])) for t in ORDER)), file=sys.stderr)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
