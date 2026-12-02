#!/usr/bin/env python3
"""Writes cases/*.json: the test problems of every phase, transcribed from Kassimali (Structural Analysis,
6th SI) and Hibbeler (Structural Analysis, 8th) worked examples. "expect" holds the answers as
printed in the book (checked by theory_reference.py at bookTol, 0.5% unless noted).
Units: kN, m, kN-m. Angles in degrees, counterclockwise from +X (or from the member axis i->j
when dir = 'local'). Couples + counterclockwise. Joint loads FX + right, FY + up."""
import json, os, math, copy

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cases')   # tools/theory/cases
cases = []
def case(cid, module, name, source, inp, expect, **kw):
    c = dict(id=cid, module=module, name=name, source=source, input=inp, expect=expect); c.update(kw)
    cases.append(c)

J = lambda id, x, y=None, sup='free', **kw: dict(id=id, x=x, **({} if y is None else {'y': y}), support=sup, **kw)
M = lambda i, j, **kw: dict(id=i + j, i=i, j=j, **kw)
deg = lambda dx, dy: math.degrees(math.atan2(dy, dx))

# =================================================================== Determinacy (module 1)
D = 'theory/determinacy'
case('DT-1', D, 'Beam, fixed end and two rollers', 'Kassimali Ex. 3.1(a), Fig. 3.17(a)',
     dict(mode='beam', joints=[J('A', 0, sup='fixed'), J('B', 4, sup='rollerY'), J('C', 8, sup='rollerY')]),
     {'det.r': 5, 'det.status': 'indeterminate', 'det.degree': 2})
case('DT-2', D, 'Two fixed ends joined by a hinge', 'Kassimali Ex. 3.1(b), Fig. 3.17(b)',
     dict(mode='beam', joints=[J('A', 0, sup='fixed'), J('B', 4, hinge=True), J('C', 8, sup='fixed')]),
     {'det.r': 6, 'det.ec': 1, 'det.status': 'indeterminate', 'det.degree': 2})
case('DT-3', D, 'Beam with two internal hinges (Gerber beam)', 'Kassimali Ex. 3.1(d), Fig. 3.17(d) (spans chosen)',
     dict(mode='beam', joints=[J('A', 0, sup='pin'), J('B', 3, hinge=True), J('C', 5, sup='rollerY'),
                               J('D', 7, hinge=True), J('E', 9, sup='rollerY'), J('F', 12, sup='rollerY')]),
     {'det.r': 5, 'det.ec': 2, 'det.status': 'determinate', 'det.degree': 0})
case('DT-4', D, 'Three collinear hinges: counts say determinate, geometrically unstable', 'Kassimali Fig. 3.16 (spans chosen)',
     dict(mode='beam', joints=[J('A', 0, sup='fixed'), J('B', 2, hinge=True), J('C', 4, hinge=True),
                               J('D', 6, hinge=True), J('E', 8, sup='fixed')]),
     {'det.r': 6, 'det.ec': 3, 'det.status': 'unstable', 'det.geometric': True})
case('DT-5', D, 'Gable frame, hinge at the ridge, pinned bases', 'Kassimali Ex. 3.1(f), Fig. 3.17(f) (dimensions chosen)',
     dict(mode='frame', joints=[J('A', 0, 0, 'pin'), J('B', 0, 4), J('C', 3, 6, hinge=True), J('D', 6, 4), J('E', 6, 0, 'pin')],
          members=[M('A', 'B'), M('B', 'C'), M('C', 'D'), M('D', 'E')]),
     {'det.r': 4, 'det.ec': 1, 'det.status': 'determinate', 'det.degree': 0})
case('DT-6', D, 'Portal frame with three hinges, fixed bases', 'Kassimali Ex. 3.1(g), Fig. 3.17(g) (dimensions chosen)',
     dict(mode='frame', joints=[J('A', 0, 0, 'fixed'), J('B', 0, 3, hinge=True), J('C', 0, 6), J('D', 4, 6, hinge=True),
                                J('E', 8, 6), J('F', 8, 3, hinge=True), J('G', 8, 0, 'fixed')],
          members=[M('A', 'B'), M('B', 'C'), M('C', 'D'), M('D', 'E'), M('E', 'F'), M('F', 'G')]),
     {'det.r': 6, 'det.ec': 3, 'det.status': 'determinate', 'det.degree': 0})
case('DT-7', D, 'Portal frame, fixed bases', 'Kassimali Sec. 5.5 (3m + r vs 3j + ec)',
     dict(mode='frame', joints=[J('A', 0, 0, 'fixed'), J('B', 0, 5), J('C', 6, 5), J('D', 6, 0, 'fixed')],
          members=[M('A', 'B'), M('B', 'C'), M('C', 'D')]),
     {'det.m': 3, 'det.j': 4, 'det.r': 6, 'det.status': 'indeterminate', 'det.degree': 3})
ROOF = [J('A', 0, 0, 'pin'), J('B', 3, 1), J('C', 5, 1), J('D', 8, 0, 'rollerY'), J('E', 4, 5), J('P', 2, 2.5), J('Q', 6, 2.5)]
ROOFM = [M('A', 'B'), M('C', 'D'), M('A', 'P'), M('P', 'E'), M('E', 'Q'), M('Q', 'D'), M('B', 'P'), M('B', 'E'), M('C', 'E'), M('C', 'Q')]
case('DT-8', D, 'Roof truss without the tie BC', 'Kassimali Ex. 4.2(f), Fig. 4.15(f) (dimensions chosen)',
     dict(mode='truss', joints=ROOF, members=ROOFM),
     {'det.m': 10, 'det.j': 7, 'det.r': 3, 'det.status': 'unstable'})
case('DT-9', D, 'Roof truss with the tie BC added', 'Kassimali Ex. 4.2(g), Fig. 4.15(g)',
     dict(mode='truss', joints=ROOF, members=ROOFM + [M('B', 'C')]),
     {'det.m': 11, 'det.j': 7, 'det.r': 3, 'det.status': 'determinate', 'det.degree': 0})
case('DT-10', D, 'Roof truss without the tie, both supports pinned', 'Kassimali Ex. 4.2(h), Fig. 4.15(h)',
     dict(mode='truss', joints=[dict(j, support='pin') if j['id'] == 'D' else j for j in ROOF], members=ROOFM),
     {'det.m': 10, 'det.j': 7, 'det.r': 4, 'det.status': 'determinate', 'det.degree': 0})
case('DT-11', D, 'Two rigid parts joined by three parallel bars: m + r = 2j but unstable', 'Kassimali Ex. 4.2(j), Fig. 4.15(j) (dimensions chosen)',
     dict(mode='truss', joints=[J('A', 0, 0, 'pin'), J('D', 2, 1.5), J('B', 2, -1.5), J('C', 3, 0),
                                J('E', 5, 0), J('H', 6, 1.5), J('F', 6, -1.5), J('G', 8, 0, 'rollerY')],
          members=[M('A', 'D'), M('A', 'B'), M('D', 'C'), M('B', 'C'), M('A', 'C'),
                   M('H', 'E'), M('E', 'F'), M('H', 'G'), M('F', 'G'), M('E', 'G'),
                   M('D', 'H'), M('C', 'E'), M('B', 'F')]),
     {'det.m': 13, 'det.j': 8, 'det.r': 3, 'det.status': 'unstable', 'det.geometric': True})

# =================================================================== Reactions, shear and moment (module 2)
S = 'theory/shear-moment'
case('RX-1', S, 'Beam on an inclined roller', 'Kassimali Ex. 3.2, Fig. 3.18',
     dict(mode='beam', joints=[J('A', 0, sup='inclined', angle=deg(4, -3)), J('B', 6, sup='pin'), J('C', 7.5)],
          loads=[dict(type='point', x=3, P=54, angle=240), dict(type='point', x=7.5, P=27, angle=-90)]),
     {'R.A.R': 20.8, 'R.B.Rx': 14.5, 'R.B.Ry': 57.1})
case('RX-2', S, 'Cantilever with a couple, uniform and point loads', 'Kassimali Ex. 3.3, Fig. 3.19',
     dict(mode='beam', joints=[J('A', 0), J('B', 14, sup='fixed')],
          loads=[dict(type='couple', x=0, C=-400), dict(type='dist', x1=0, x2=6, w1=15, w2=15, angle=-90),
                 dict(type='point', x=10, P=160, angle=-90)]),
     {'R.B.Rx': 0, 'R.B.Ry': 250, 'R.B.M': -1230})
case('RX-3', S, 'Cantilever frame, uniform and trapezoidal loads', 'Kassimali Ex. 3.4, Fig. 3.20',
     dict(mode='frame', joints=[J('A', 0, 0, 'fixed'), J('B', 0, 15), J('C', 9, 15)],
          members=[M('A', 'B'), M('B', 'C')],
          loads=[dict(member='AB', type='dist', w1=2, w2=2, angle=0), dict(member='BC', type='dist', w1=2, w2=5, angle=-90)]),
     {'R.A.Rx': -30, 'R.A.Ry': 31.5, 'R.A.M': 387})
case('RX-4', S, 'Frame with a triangular load on the column', 'Kassimali Ex. 3.5, Fig. 3.21',
     dict(mode='frame', joints=[J('A', 0, 0, 'pin'), J('T', 0, 5.4), J('C', 3.6, 5.4), J('E', 5.4, 5.4), J('D', 3.6, 3.6, FX=-67), J('B', 3.6, 1.8, 'rollerY')],
          members=[M('A', 'T'), M('T', 'C'), M('C', 'E'), M('C', 'D'), M('D', 'B')],
          loads=[dict(member='AT', type='dist', w1=37, w2=0, angle=0), dict(member='TC', type='dist', w1=22, angle=-90),
                 dict(member='CE', type='dist', w1=22, angle=-90)]),
     {'R.A.Rx': -32.9, 'R.A.Ry': 46.75, 'R.B.Ry': 72.05})
case('RX-5', S, 'Frame with a sloping member under a normal trapezoidal load', 'Kassimali Ex. 3.6, Fig. 3.22',
     dict(mode='frame', joints=[J('A', 0, 0, 'rollerY'), J('B', 7.2, 3), J('D', 10.8, 3, FY=-222.5), J('C', 14.4, 3, 'pin')],
          members=[M('A', 'B'), M('B', 'D'), M('D', 'C')],
          loads=[dict(member='AB', type='dist', w1=43.8, w2=29.2, angle=-90, dir='local')]),
     {'R.C.Rx': -109.5, 'R.C.Ry': 216.03, 'R.A.Ry': 269.27})
case('RX-6', S, 'Continuous beam with two internal hinges', 'Kassimali Ex. 3.7, Fig. 3.23',
     dict(mode='beam', joints=[J('A', 0, sup='pin'), J('B', 20, hinge=True), J('C', 40, sup='rollerY'), J('D', 90, sup='rollerY'),
                               J('E', 110, hinge=True), J('F', 130, sup='rollerY')],
          loads=[dict(type='dist', x1=0, x2=40, w1=5, angle=-90), dict(type='dist', x1=40, x2=130, w1=3, angle=-90)]),
     {'R.A.Rx': 0, 'R.A.Ry': 50, 'R.C.Ry': 241, 'R.D.Ry': 149, 'R.F.Ry': 30})
case('RX-7', S, 'Three-hinged gable frame under wind', 'Kassimali Ex. 3.10, Fig. 3.26',
     dict(mode='frame', joints=[J('A', 0, 0, 'pin'), J('P', 0, 3.6), J('B', 2.4, 5.4, hinge=True), J('Q', 4.8, 3.6), J('C', 4.8, 0, 'pin')],
          members=[M('A', 'P'), M('P', 'B'), M('B', 'Q'), M('Q', 'C')],
          loads=[dict(member='AP', type='dist', w1=3.75, angle=0), dict(member='PB', type='dist', w1=0.75, angle=-90, dir='local'),
                 dict(member='BQ', type='dist', w1=3.3, angle=90, dir='local'), dict(member='QC', type='dist', w1=2.4, angle=0)]),
     {'R.A.Ry': -15.77, 'R.A.Rx': -16.63, 'R.C.Rx': -12.8, 'R.C.Ry': 9.65})
case('RX-8', S, 'Three-hinged frame with unequal columns', 'Kassimali Ex. 3.11, Fig. 3.27',
     dict(mode='frame', joints=[J('A', 0, 0, 'pin'), J('P', 0, 9, FX=111.25), J('B', 6, 9, hinge=True), J('Q', 12, 9), J('C', 12, 3, 'pin')],
          members=[M('A', 'P'), M('P', 'B'), M('B', 'Q'), M('Q', 'C')],
          loads=[dict(member='PB', type='dist', w1=43.8, angle=-90), dict(member='BQ', type='dist', w1=43.8, angle=-90)]),
     {'R.A.Rx': 60.62, 'R.A.Ry': 222.33, 'R.C.Rx': -171.87, 'R.C.Ry': 303.27})
case('SM-1', S, 'Internal forces at a point', 'Kassimali Ex. 5.1, Fig. 5.3',
     dict(mode='beam', joints=[J('A', 0, sup='pin'), J('C', 12, sup='rollerY')],
          loads=[dict(type='point', x=4, P=150, angle=-90), dict(type='point', x=8, P=120, angle=180 + deg(4, 3))],
          sections=[dict(x=6, label='B')]),
     {'R.A.Rx': 96, 'R.A.Ry': 124, 'R.C.Ry': 98, 'sec.B.N': -96, 'sec.B.V': -26, 'sec.B.M': 444})
case('SM-2', S, 'Simple beam, two point loads', 'Kassimali Ex. 5.5, Fig. 5.9',
     dict(mode='beam', joints=[J('A', 0, sup='pin'), J('D', 9, sup='rollerY')],
          loads=[dict(type='point', x=3, P=60, angle=-90), dict(type='point', x=6, P=150, angle=-90)],
          sections=[dict(x=3, label='B')]),
     {'R.A.Ry': 90, 'R.D.Ry': 120, 'sec.B.M': 270, 'beam.Mmax': 360, 'beam.xMmax': 6})
case('SM-3', S, 'Cantilever with a point load and an end couple', 'Kassimali Ex. 5.6, Fig. 5.10',
     dict(mode='beam', joints=[J('A', 0, sup='fixed'), J('C', 10)],
          loads=[dict(type='point', x=6, P=70, angle=-90), dict(type='couple', x=10, C=-200)],
          sections=[dict(x=6, label='B')]),
     {'R.A.Ry': 70, 'R.A.M': 620, 'beam.Mmin': -620, 'sec.B.M': -200})
case('SM-4', S, 'Simple beam: uniform load, couple and inclined load', 'Kassimali Ex. 5.7, Fig. 5.11',
     dict(mode='beam', joints=[J('A', 0, sup='pin'), J('D', 27, sup='rollerY')],
          loads=[dict(type='dist', x1=0, x2=15, w1=10, angle=-90), dict(type='couple', x=15, C=-162),
                 dict(type='point', x=21, P=50, angle=180 + deg(3, 4))],
          sections=[dict(x=15, side='left', label='B-'), dict(x=21, label='C')]),
     {'R.A.Rx': 30, 'R.A.Ry': 111.22, 'R.D.Ry': 78.78, 'sec.B-.M': 543.15, 'sec.C.M': 472.47,
      'beam.Mmax': 705.15, 'beam.xMmax': 15})
case('SM-5', S, 'Beam with two overhangs under a trapezoidal load', 'Kassimali Ex. 5.8, Fig. 5.12',
     dict(mode='beam', joints=[J('A', 0), J('B', 6, sup='pin'), J('C', 16, sup='rollerY'), J('D', 19)],
          loads=[dict(type='dist', x1=0, x2=6, w1=0, w2=45, angle=-90), dict(type='dist', x1=6, x2=16, w1=45, angle=-90),
                 dict(type='dist', x1=16, x2=19, w1=45, w2=0, angle=-90)],
          sections=[dict(x=16, label='C')]),
     {'R.B.Ry': 380.25, 'R.C.Ry': 272.25, 'beam.Mmax': 398.31, 'beam.xMmax': 11.45, 'beam.Mmin': -270,
      'sec.C.M': -67.5, 'beam.x0.1': 7.24, 'beam.x0.2': 15.66}, bookTol=0.01,
     note='Book gives the inflection points as 1.24 m right of B and 0.34 m left of C (two figures), so 1% here.')
case('SM-6', S, 'Fixed-end beam with an internal hinge and an overhang', 'Kassimali Ex. 5.9, Fig. 5.13',
     dict(mode='beam', joints=[J('A', 0, sup='fixed'), J('B', 10, hinge=True), J('C', 20, sup='rollerY'), J('D', 25)],
          loads=[dict(type='dist', x1=10, x2=20, w1=20, angle=-90), dict(type='point', x=25, P=100, angle=-90)]),
     {'R.A.Ry': 50, 'R.A.M': 500, 'R.C.Ry': 250, 'beam.Mmax': 62.5, 'beam.xMmax': 12.5, 'beam.Mmin': -500})
case('SM-7', S, 'Beam with an overhang (Hibbeler)', 'Hibbeler Ex. 4.11, Fig. 4-15',
     dict(mode='beam', joints=[J('A', 0), J('B', 0.75, sup='rollerY'), J('C', 1.75, sup='pin')],
          loads=[dict(type='dist', x1=0, x2=1.75, w1=10, angle=-90)]),
     {'R.B.Ry': 15.31, 'R.C.Ry': 2.19, 'beam.Mmin': -2.81, 'beam.Mmax': 0.239, 'beam.xMmax': 1.531})
case('FR-1', S, 'Portal frame on a pin and a roller', 'Kassimali Ex. 5.13, Fig. 5.23',
     dict(mode='frame', joints=[J('A', 0, 0, 'pin'), J('B', 0, 7, FX=90), J('C', 9, 7), J('D', 9, 2, 'rollerY')],
          members=[M('A', 'B'), M('B', 'C'), M('C', 'D')],
          loads=[dict(member='BC', type='dist', w1=30, angle=-90)]),
     {'R.A.Rx': -90, 'R.A.Ry': 65, 'R.D.Ry': 205, 'end.BC.Mi': 630, 'end.AB.Ni': -65, 'end.CD.Ni': -205,
      'mem.BC.xMmax': 2.17})
case('FR-2', S, 'Cantilever frame (fixed column, overhanging beam)', 'Kassimali Ex. 5.14, Fig. 5.24',
     dict(mode='frame', joints=[J('A', 0, 0, 'fixed'), J('D', 0, 3, FX=100), J('B', 0, 6), J('C', 5, 6)],
          members=[M('A', 'D'), M('D', 'B'), M('B', 'C')],
          loads=[dict(member='BC', type='dist', w1=25, angle=-90)]),
     {'R.A.Rx': -100, 'R.A.Ry': 125, 'R.A.M': 612.5, 'end.BC.Mi': -312.5, 'end.AD.Ni': -125})

# =================================================================== Trusses (module 3)
T = 'theory/truss'
case('TR-1', T, 'Warren truss, method of joints', 'Kassimali Ex. 4.4, Fig. 4.19',
     dict(mode='truss', joints=[J('A', 0, 0, 'pin'), J('B', 6, 0, FY=-100), J('C', 12, 0, FY=-125), J('D', 18, 0, FY=-50), J('E', 24, 0, 'rollerY'),
                                J('F', 6, 4.5), J('G', 12, 4.5), J('H', 18, 4.5)],
          members=[M('A', 'B'), M('B', 'C'), M('C', 'D'), M('D', 'E'), M('F', 'G'), M('G', 'H'), M('A', 'F'), M('B', 'F'),
                   M('C', 'F'), M('C', 'G'), M('C', 'H'), M('D', 'H'), M('E', 'H')]),
     {'R.A.Ry': 150, 'R.E.Ry': 125, 'N.AB': 200, 'N.BC': 200, 'N.CD': 166.7, 'N.DE': 166.7, 'N.FG': -266.7, 'N.GH': -266.7,
      'N.AF': -250, 'N.BF': 100, 'N.CF': 83.4, 'N.CG': 0, 'N.CH': 125, 'N.DH': 50, 'N.EH': -208.4}, zeroFloor=1)
case('TR-2', T, 'Truss with a top joint loaded sideways', 'Kassimali Ex. 4.5, Fig. 4.20',
     dict(mode='truss', joints=[J('A', 0, 0, 'pin'), J('B', 5, 0, 'rollerY'), J('C', 0, 6, FX=50), J('D', 2.5, 6), J('E', 0, 12, FX=25, FY=-30)],
          members=[M('A', 'B'), M('A', 'C'), M('C', 'E'), M('C', 'D'), M('D', 'E'), M('A', 'D'), M('B', 'D')]),
     {'R.A.Rx': -75, 'R.A.Ry': -90, 'R.B.Ry': 120, 'N.AB': 50, 'N.AC': 30, 'N.CE': 30, 'N.CD': -50, 'N.DE': -65, 'N.AD': 65, 'N.BD': -130})
case('TR-3', T, 'Three-hinged trussed arch', 'Kassimali Ex. 4.6, Fig. 4.21',
     dict(mode='truss', joints=[J('A', 0, 0, 'pin'), J('E', 0, 8, FX=15, FY=-10), J('F', 8, 8, FY=-20), J('G', 16, 8, FY=-10),
                                J('B', 16, 2, 'pin'), J('C', 4, 4), J('D', 12, 5)],
          members=[M('A', 'E'), M('E', 'F'), M('F', 'G'), M('G', 'B'), M('A', 'C'), M('C', 'F'), M('C', 'E'), M('F', 'D'), M('D', 'B'), M('D', 'G')]),
     {'R.A.Rx': 5, 'R.A.Ry': 15, 'R.B.Rx': -20, 'R.B.Ry': 25, 'N.AE': -10, 'N.EF': -15, 'N.FG': 0, 'N.GB': -10, 'N.AC': -7.07,
      'N.CF': -7.07, 'N.CE': 0, 'N.FD': -25, 'N.DB': -25, 'N.DG': 0}, zeroFloor=1)
case('TR-4', T, 'Cantilever truss, method of sections', 'Kassimali Ex. 4.7, Fig. 4.22 (web members other than DG inferred from the figure; they do not change the answers)',
     dict(mode='truss', joints=[J('A', 0, 0, 'pin'), J('B', 4, 0), J('C', 8, 0), J('D', 12, 0), J('E', 0, 3, 'rollerX'),
                                J('F', 4, 3, FY=-120), J('G', 8, 3, FY=-120), J('H', 12, 3, FY=-120), J('I', 16, 3, FY=-60)],
          members=[M('E', 'F'), M('F', 'G'), M('G', 'H'), M('H', 'I'), M('A', 'B'), M('B', 'C'), M('C', 'D'), M('A', 'E'),
                   M('B', 'F'), M('C', 'G'), M('D', 'H'), M('E', 'B'), M('B', 'G'), M('D', 'G'), M('D', 'I')],
          sections=[dict(cut=['CD', 'DG', 'GH'])]),
     {'N.GH': 80, 'N.DG': 300, 'N.CD': -320})
case('TR-5', T, 'Parker-type roof truss, method of sections', 'Kassimali Ex. 4.8, Fig. 4.23',
     dict(mode='truss', joints=[J('A', 0, 0, 'pin'), J('B', 4, 0, FY=-40), J('C', 8, 0, FY=-40), J('D', 12, 0, FY=-40), J('E', 16, 0, FY=-40),
                                J('F', 20, 0, FY=-40), J('G', 24, 0, 'rollerY'), J('H', 4, 3), J('I', 8, 5), J('J', 12, 6), J('K', 16, 5), J('L', 20, 3)],
          members=[M('A', 'B'), M('B', 'C'), M('C', 'D'), M('D', 'E'), M('E', 'F'), M('F', 'G'),
                   M('A', 'H'), M('H', 'I'), M('I', 'J'), M('J', 'K'), M('K', 'L'), M('L', 'G'),
                   M('B', 'H'), M('C', 'I'), M('D', 'J'), M('E', 'K'), M('F', 'L'),
                   M('B', 'I'), M('C', 'J'), M('E', 'J'), M('F', 'K')],
          sections=[dict(cut=['IJ', 'CJ', 'CD'])]),
     {'R.A.Ry': 100, 'R.G.Ry': 100, 'N.IJ': -132, 'N.CJ': 14.42})
case('TR-6', T, 'Roof truss (Hibbeler)', 'Hibbeler Ex. 3.2, Fig. 3-20',
     dict(mode='truss', joints=[J('A', 0, 0, 'pin'), J('B', 4, 0), J('C', 8, 0), J('D', 12, 0, 'rollerY'),
                                J('G', 2, 2*math.tan(math.radians(30)), FY=-3), J('F', 6, 6*math.tan(math.radians(30)), FY=-2),
                                J('E', 10, 2*math.tan(math.radians(30)), FY=-3)],
          members=[M('A', 'G'), M('G', 'F'), M('F', 'E'), M('E', 'D'), M('A', 'B'), M('B', 'C'), M('C', 'D'),
                   M('G', 'B'), M('B', 'F'), M('F', 'C'), M('C', 'E')]),
     {'R.A.Ry': 4, 'R.D.Ry': 4, 'N.AG': -8, 'N.AB': 6.928, 'N.GB': -3, 'N.GF': -5, 'N.BF': 1.73, 'N.BC': 3.46})

# =================================================================== Deflections (module 5)
# E in kN/m2, I in m4, A in m2. Displacements in m (+ right, + up), rotations in rad (+ counterclockwise).
# Book answers are magnitudes with an arrow; the sign below follows the arrow.
F = 'theory/deflection'
GPa = 1e6; mm4 = 1e-12; mm2 = 1e-6
case('DF-1', F, 'Cantilever, end load: slope and deflection (double integration)', 'Kassimali Ex. 6.2, Fig. 6.3',
     dict(mode='beam', method='double-integration', E=200*GPa, I=315e6*mm4,
          joints=[J('A', 0, sup='fixed'), J('B', 6.5)], loads=[dict(type='point', x=6.5, P=67)],
          points=[dict(label='B', x=6.5)]),
     {'d.B.rot': -0.0224, 'd.B.dy': -0.0974}, bookTol=0.005)
case('DF-2', F, 'Cantilever with two moments of inertia (moment-area / conjugate beam)', 'Kassimali Ex. 6.3 and 6.8, Fig. 6.5',
     dict(mode='beam', method='moment-area', E=200*GPa,
          joints=[J('A', 0, sup='fixed'), J('B', 5), J('C', 8)],
          members=[M('A', 'B', I=2.5e9*mm4), M('B', 'C', I=1.25e9*mm4)],
          loads=[dict(type='point', x=8, P=90)], points=[dict(label='B', x=5), dict(label='C', x=8)]),
     {'d.B.rot': -0.0049, 'd.B.dy': -0.01425, 'd.C.rot': -0.0066, 'd.C.dy': -0.032}, bookTol=0.02)
case('DF-3', F, 'Simple beam, two point loads: end slopes and deflections', 'Kassimali Ex. 6.4 and 6.10, Fig. 6.6',
     dict(mode='beam', method='conjugate-beam', E=12.5*GPa, I=1.92e10*mm4,
          joints=[J('A', 0, sup='pin'), J('D', 12, sup='rollerY')],
          loads=[dict(type='point', x=6, P=270), dict(type='point', x=9, P=180)],
          points=[dict(label='A', x=0), dict(label='D', x=12), dict(label='B', x=6), dict(label='C', x=9)]),
     {'d.A.rot': -0.014, 'd.D.rot': 0.016, 'd.B.dy': -0.059, 'd.C.dy': -0.043}, bookTol=0.03)
case('DF-4', F, 'Simple beam, maximum deflection', 'Kassimali Ex. 6.5 and 6.11, Fig. 6.7',
     dict(mode='beam', method='moment-area', E=200*GPa, I=700e6*mm4, max=True,
          joints=[J('A', 0, sup='pin'), J('C', 15, sup='rollerY')], loads=[dict(type='point', x=10, P=120)]),
     {'d.max.dy': -0.0517}, bookTol=0.005)
case('DF-5', F, 'Beam with an internal hinge and two moments of inertia', 'Kassimali Ex. 6.6 and 6.12, Fig. 6.8',
     dict(mode='beam', method='moment-area', E=200*GPa,
          joints=[J('A', 0, sup='pin'), J('B', 3), J('C', 6, hinge=True), J('D', 9, sup='rollerY'), J('E', 14, sup='rollerY'), J('F', 17)],
          members=[M('A', 'B', I=2080e6*mm4), M('B', 'C', I=2080e6*mm4), M('C', 'D', I=1040e6*mm4), M('D', 'E', I=1040e6*mm4), M('E', 'F', I=1040e6*mm4)],
          loads=[dict(type='point', x=3, P=180), dict(type='point', x=17, P=67.5)],
          points=[dict(label='A', x=0), dict(label='C', x=6)]),
     {'d.A.rot': -0.003, 'd.C.dy': -0.0128}, bookTol=0.04,
     note='The book prints the slope at A to one significant figure (0.003 rad).')
case('DF-6', F, 'Overhanging beam, deflection at the free end', 'Kassimali Ex. 6.7, 6.13 and 7.9, Fig. 6.11',
     dict(mode='beam', method='virtual-work', E=200*GPa, I=830e6*mm4,
          joints=[J('A', 0, sup='pin'), J('B', 9, sup='rollerY'), J('C', 12)],
          loads=[dict(type='dist', x1=0, x2=9, w1=30), dict(type='point', x=12, P=55)], points=[dict(label='C', x=12)]),
     {'d.C.dy': 0.00454}, bookTol=0.005)
case('DF-7', F, 'Simple beam with a stiffer middle part (virtual work)', 'Kassimali Ex. 7.8, Fig. 7.13',
     dict(mode='beam', method='virtual-work', E=200*GPa,
          joints=[J('A', 0, sup='pin'), J('B', 3), J('C', 6), J('D', 9), J('E', 12, sup='rollerY')],
          members=[M('A', 'B', I=300e6*mm4), M('B', 'C', I=600e6*mm4), M('C', 'D', I=600e6*mm4), M('D', 'E', I=300e6*mm4)],
          loads=[dict(type='point', x=6, P=150)], points=[dict(label='D', x=9)]),
     {'d.D.dy': -0.0366}, bookTol=0.005)
case('DF-8', F, 'Three-member truss, horizontal deflection', 'Kassimali Ex. 7.1, Fig. 7.5',
     dict(mode='truss', method='virtual-work', E=70*GPa, A=4000*mm2,
          joints=[J('A', 0, 0, 'pin'), J('B', 1.2, 0, 'rollerY'), J('C', 2.7, 3.6, FY=-200)],
          members=[M('A', 'B'), M('A', 'C'), M('B', 'C')], points=[dict(label='C', joint='C')]),
     {'d.C.dx': 0.042}, bookTol=0.01)
case('DF-9', F, 'Truss, horizontal and vertical deflection of a joint', 'Kassimali Ex. 7.3 and 7.18, Fig. 7.7',
     dict(mode='truss', method='virtual-work', E=200*GPa, A=1200*mm2,
          joints=[J('A', 0, 0, 'pin'), J('B', 4, 0, FY=-84), J('C', 7, 0, 'rollerY'), J('D', 4, 4, FX=-35)],
          members=[M('A', 'B'), M('B', 'C'), M('A', 'D'), M('B', 'D'), M('C', 'D')], points=[dict(label='B', joint='B')]),
     {'d.B.dx': 0.00035, 'd.B.dy': -0.00332}, bookTol=0.01)
case('DF-10', F, 'Roof truss, temperature changes', 'Kassimali Ex. 7.4, Fig. 7.8',
     dict(mode='truss', method='virtual-work', alpha=1.2e-5,
          joints=[J('A', 0, 0, 'pin'), J('B', 3, 0), J('C', 6, 0), J('D', 9, 0), J('E', 12, 0, 'rollerY'),
                  J('F', 3, 2.25), J('G', 6, 4.5), J('H', 9, 2.25)],
          members=[M('A', 'B', dT=-8), M('B', 'C', dT=-8), M('C', 'D'), M('D', 'E'), M('A', 'F', dT=30), M('F', 'G', dT=30),
                   M('G', 'H', dT=30), M('H', 'E', dT=30), M('B', 'F'), M('C', 'G'), M('D', 'H'), M('F', 'C'), M('C', 'H')],
          points=[dict(label='C', joint='C')]),
     {'d.C.dy': 0.00488}, bookTol=0.005)
case('DF-11', F, 'Truss, fabrication errors', 'Kassimali Ex. 7.5, Fig. 7.9',
     dict(mode='truss', method='virtual-work',
          joints=[J('A', 0, 0, 'pin'), J('B', 6, 0), J('C', 12, 0, 'rollerY'), J('D', 18, 0), J('E', 6, 6), J('F', 12, 6)],
          members=[M('A', 'B'), M('B', 'C'), M('C', 'D'), M('E', 'F', dL=-0.010), M('A', 'E'), M('F', 'D'),
                   M('B', 'E'), M('C', 'F', dL=0.015), M('E', 'C')], points=[dict(label='D', joint='D')]),
     {'d.D.dy': 0.025}, bookTol=0.005)
case('DF-12', F, 'Frame, rotation of a joint', 'Kassimali Ex. 7.11 and 7.17, Fig. 7.16',
     dict(mode='frame', method='virtual-work', E=200*GPa, I=1000e6*mm4,
          joints=[J('A', 0, 0, 'pin'), J('B', 0, 4, FX=180), J('C', 0, 8), J('D', 12, 8, 'rollerY')],
          members=[M('A', 'B'), M('B', 'C'), M('C', 'D')], loads=[dict(member='CD', type='dist', w1=20)],
          points=[dict(label='C', joint='C')]),
     {'d.C.rot': 0.0216}, bookTol=0.005, bookAbs=True,
     note='The book gives the magnitude of the rotation of joint C; expect carries the sign.')
case('DF-13', F, 'Frame with a hinge, axial deformation included', 'Kassimali Ex. 7.13, Fig. 7.18',
     dict(mode='frame', method='virtual-work', E=200*GPa, I=400e6*mm4, A=225e2*mm2, axial=True,
          joints=[J('A', 0, 0, 'pin'), J('B', 0, 4.5, FX=50), J('H', 3, 4.5, hinge=True), J('C', 6, 4.5), J('D', 6, 0, 'pin')],
          members=[M('A', 'B'), M('B', 'H'), M('H', 'C'), M('C', 'D')],
          loads=[dict(member='BH', type='dist', w1=30), dict(member='HC', type='dist', w1=30)],
          points=[dict(label='C', joint='C')]),
     {'d.C.dx': 0.01584}, bookTol=0.005)
case('DF-14', F, 'Frame of DF-12 with E and I left blank: answer in 1/EI', 'Kassimali Ex. 7.11 (rotation 4320/EI)',
     dict(mode='frame', method='virtual-work',
          joints=[J('A', 0, 0, 'pin'), J('B', 0, 4, FX=180), J('C', 0, 8), J('D', 12, 8, 'rollerY')],
          members=[M('A', 'B'), M('B', 'C'), M('C', 'D')], loads=[dict(member='CD', type='dist', w1=20)],
          points=[dict(label='C', joint='C')]),
     {'d.C.rot': 4320}, bookTol=0.002, bookAbs=True,
     note='Blank E and I: the result is the coefficient of 1/EI (kN m2).')

# =================================================================== Influence lines and moving loads (module 6)
I_ = 'theory/influence'
case('IL-1', I_, 'Simple beam: influence lines of reactions, shear and moment', 'Kassimali Ex. 8.1, Fig. 8.3',
     dict(mode='beam', joints=[J('A', 0, sup='pin'), J('C', 5, sup='rollerY')],
          functions=[dict(label='Ay', kind='Ry', joint='A'), dict(label='Cy', kind='Ry', joint='C'),
                     dict(label='SB', kind='V', x=3), dict(label='MB', kind='M', x=3)],
          points=[dict(label='Bl', x=3, side='left'), dict(label='Br', x=3, side='right')]),
     {'il.Ay.Br': 0.4, 'il.Cy.Br': 0.6, 'il.SB.Bl': -0.6, 'il.SB.Br': 0.4, 'il.MB.Br': 1.2})
case('IL-2', I_, 'Girder with floor system: panel shear and moment', 'Kassimali Ex. 8.9, Fig. 8.14',
     dict(mode='beam', floor=[0, 6, 12, 18], joints=[J('A', 0, sup='pin'), J('D', 18, sup='rollerY')],
          functions=[dict(label='SBC', kind='V', x=9), dict(label='MB', kind='M', x=6)],
          points=[dict(label='B', x=6), dict(label='C', x=12)]),
     {'il.SBC.B': -1/3, 'il.SBC.C': 1/3, 'il.MB.B': 4})
case('IL-3', I_, 'Parker truss: member force influence lines', 'Kassimali Ex. 8.12, Fig. 8.19',
     dict(mode='truss', deckY=0, joints=[J('A', 0, 0, 'pin'), J('B', 4, 0), J('C', 8, 0), J('D', 12, 0), J('E', 16, 0, 'rollerY'),
                                     J('F', 4, 3), J('G', 8, 4), J('H', 12, 3)],
          members=[M('A', 'B'), M('B', 'C'), M('C', 'D'), M('D', 'E'), M('A', 'F'), M('F', 'G'), M('G', 'H'), M('H', 'E'),
                   M('B', 'F'), M('C', 'G'), M('D', 'H'), M('F', 'C'), M('C', 'H')],
          functions=[dict(label='AF', kind='N', member='AF'), dict(label='CF', kind='N', member='FC'),
                     dict(label='FG', kind='N', member='FG'), dict(label='CG', kind='N', member='CG')],
          points=[dict(label='B', x=4), dict(label='C', x=8)]),
     {'il.AF.B': -1.25, 'il.CF.B': -0.625, 'il.CF.C': 0.417, 'il.FG.B': -0.515, 'il.FG.C': -1.031, 'il.CG.C': 0.5}, bookTol=0.005)
GB = [J('A', 0, sup='pin'), J('B', 4, hinge=True), J('C', 8, sup='rollerY'), J('D', 18, sup='rollerY'), J('E', 22, hinge=True), J('F', 26, sup='rollerY')]
case('ML-1', I_, 'Beam with hinges: largest reaction from a concentrated live load', 'Kassimali Ex. 9.1, Fig. 9.2',
     dict(mode='beam', joints=GB, functions=[dict(label='Cy', kind='Ry', joint='C')],
          points=[dict(label='B', x=4), dict(label='E', x=22)], moving=dict(P=50)),
     {'il.Cy.B': 1.4, 'il.Cy.E': -0.4, 'mv.Cy.max': 70})
case('ML-2', I_, 'Beam with hinges: largest reaction from a uniform live load', 'Kassimali Ex. 9.2, Fig. 9.4',
     dict(mode='beam', joints=GB, functions=[dict(label='Cy', kind='Ry', joint='C')], moving=dict(w=15)),
     {'mv.Cy.max': 189})
case('ML-3', I_, 'Overhanging beam: concentrated and uniform live load plus dead load', 'Kassimali Ex. 9.3, Fig. 9.5',
     dict(mode='beam', joints=[J('A', 0), J('B', 3, sup='pin'), J('D', 12, sup='rollerY')],
          functions=[dict(label='SC', kind='V', x=6), dict(label='MC', kind='M', x=6)], moving=dict(P=90, w=40, wDead=20)),
     {'mv.SC.max': 200, 'mv.SC.min': -10, 'mv.MC.max': 660, 'mv.MC.min': -180})
case('ML-4', I_, 'Simple beam: shear at a point from a series of wheel loads', 'Kassimali Sec. 9.3, Fig. 9.7',
     dict(mode='beam', joints=[J('A', 0, sup='pin'), J('C', 15, sup='rollerY')],
          functions=[dict(label='SB', kind='V', x=5)],
          moving=dict(axles=[dict(P=32), dict(P=40, d=2), dict(P=60, d=1.5), dict(P=20, d=2.5)])),
     {'mv.SB.max': 74})
case('ML-5', I_, 'Warren truss: largest chord force from a series of wheel loads', 'Kassimali Ex. 9.4, Fig. 9.8',
     dict(mode='truss', deckY=0, joints=[J('A', 0, 0, 'pin'), J('B', 4, 0), J('C', 8, 0), J('D', 12, 0), J('E', 16, 0, 'rollerY'),
                                     J('F', 4, 4), J('G', 8, 4), J('H', 12, 4)],
          members=[M('A', 'B'), M('B', 'C'), M('C', 'D'), M('D', 'E'), M('A', 'F'), M('F', 'G'), M('G', 'H'), M('H', 'E'),
                   M('B', 'F'), M('C', 'G'), M('D', 'H'), M('F', 'C'), M('C', 'H')],
          functions=[dict(label='BC', kind='N', member='BC')], points=[dict(label='B', x=4)],
          moving=dict(axles=[dict(P=80), dict(P=160, d=2), dict(P=40, d=3), dict(P=160, d=4)])),
     {'il.BC.B': 0.75, 'mv.BC.max': 222.5})
case('ML-6', I_, 'Absolute maximum moment of a simple beam under a three-axle truck', 'Kassimali Ex. 9.5, Fig. 9.11',
     dict(mode='beam', joints=[J('A', 0, sup='pin'), J('B', 15, sup='rollerY')], functions=[],
          absolute=dict(axles=[dict(P=35), dict(P=145, d=4.3), dict(P=145, d=4.3)])),
     {'abs.Mmax': 842.52, 'abs.xM': 6.77})

# =================================================================== Approximate analysis (module 7)
AP = 'theory/approximate'
case('AP-1', AP, 'Girders under vertical load: inflection points at 0.1L', 'Kassimali Ex. 12.1, Fig. 12.3',
     dict(mode='frame', method='vertical',
          joints=[J('A', 0, 0, 'fixed'), J('B', 10, 0, 'fixed'), J('C', 20, 0, 'fixed'), J('D', 0, 5), J('E', 10, 5), J('F', 20, 5),
                  J('G', 0, 10), J('H', 10, 10), J('I', 20, 10)],
          members=[M('A', 'D'), M('D', 'G'), M('B', 'E'), M('E', 'H'), M('C', 'F'), M('F', 'I'), M('D', 'E'), M('E', 'F'), M('G', 'H'), M('H', 'I')],
          loads=[dict(member=g, type='dist', w1=22) for g in ('DE', 'EF', 'GH', 'HI')], girders=['DE', 'EF', 'GH', 'HI']),
     {'end.DE.Mi': -99, 'end.DE.Vi': 110, 'mem.DE.Mmax': 176, 'end.DE.Mj': -99, 'end.DE.Vj': -110})
PF = dict(joints=[J('A', 0, 0, 'fixed'), J('B', 10, 0, 'fixed'), J('C', 16, 0, 'fixed'), J('D', 0, 5, FX=90), J('E', 10, 5), J('F', 16, 5),
                  J('G', 0, 9, FX=45), J('H', 10, 9), J('I', 16, 9)],
          members=[M('A', 'D'), M('D', 'G'), M('B', 'E'), M('E', 'H'), M('C', 'F'), M('F', 'I'), M('D', 'E'), M('E', 'F'), M('G', 'H'), M('H', 'I')])
case('AP-2', AP, 'Portal method, one-storey two-bay frame', 'Kassimali Ex. 12.2, Fig. 12.7',
     dict(mode='frame', method='portal',
          joints=[J('A', 0, 0, 'fixed'), J('B', 10, 0, 'fixed'), J('C', 20, 0, 'fixed'), J('D', 0, 8, FX=60), J('E', 10, 8), J('F', 20, 8)],
          members=[M('A', 'D'), M('B', 'E'), M('C', 'F'), M('D', 'E'), M('E', 'F')]),
     {'end.AD.Mi': 60, 'end.AD.Vi': 15, 'end.AD.Ni': 12, 'end.DE.Vi': 12, 'end.DE.Mi': 60, 'end.DE.Ni': 45}, bookAbs=True)
case('AP-3', AP, 'Portal method, two-storey frame', 'Kassimali Ex. 12.3, Fig. 12.8', dict(mode='frame', method='portal', **PF),
     {'end.DG.Vi': 11.25, 'end.EH.Vi': 22.5, 'end.AD.Vi': 33.75, 'end.BE.Vi': 67.5, 'end.DG.Mi': 22.5}, bookAbs=True)
case('AP-4', AP, 'Cantilever method, two-storey frame (equal column areas)', 'Kassimali Ex. 12.4, Fig. 12.10',
     dict(mode='frame', method='cantilever', **PF),
     {'end.DG.Ni': 5.98, 'end.GH.Vi': 5.98, 'end.GH.Mi': 29.9, 'end.DG.Vj': 14.95, 'end.GH.Ni': 30.05}, bookAbs=True, bookTol=0.01)

# =================================================================== Indeterminate structures (module 8)
# End moments Mend.XY: moment at end X of member XY, counterclockwise on the member positive (Kassimali 15.1).
N_ = 'theory/indeterminate'
case('IN-1', N_, 'Propped cantilever, uniform load (force method)', 'Kassimali Ex. 13.2, Fig. 13.4',
     dict(mode='beam', method='force', joints=[J('A', 0, sup='fixed'), J('B', 10, sup='rollerY')], loads=[dict(type='dist', x1=0, x2=10, w1=24)]),
     {'R.A.M': 300, 'R.A.Ry': 150, 'R.B.Ry': 90})
case('IN-2', N_, 'Two-span beam with different I (force method)', 'Kassimali Ex. 13.3, Fig. 13.5',
     dict(mode='beam', method='force', E=200*GPa,
          joints=[J('A', 0, sup='pin'), J('B', 10, sup='rollerY'), J('D', 20, sup='rollerY')],
          members=[M('A', 'B', I=700e6*mm4), M('B', 'D', I=1400e6*mm4)],
          loads=[dict(type='dist', x1=0, x2=20, w1=15), dict(type='point', x=15, P=60)]),
     {'R.A.Ry': 52.5, 'R.B.Ry': 225, 'R.D.Ry': 82.5})
case('IN-3', N_, 'Truss with two pinned supports (force method)', 'Kassimali Ex. 13.4, Fig. 13.6',
     dict(mode='truss', method='force', E=200*GPa,
          joints=[J('A', 0, 0, 'pin'), J('B', 6, 0, FY=-100), J('C', 12, 0, FY=-100), J('D', 18, 0, 'pin'), J('E', 6, 4.5), J('F', 12, 4.5, FX=120)],
          members=[M('A', 'B', A=4000*mm2), M('B', 'C', A=4000*mm2), M('C', 'D', A=4000*mm2), M('E', 'F', A=4000*mm2),
                   M('A', 'E', A=4000*mm2), M('F', 'D', A=4000*mm2), M('B', 'E', A=2500*mm2), M('C', 'F', A=2500*mm2), M('B', 'F', A=2500*mm2)]),
     {'R.A.Rx': 66.67, 'R.A.Ry': 70, 'R.D.Rx': 186.67, 'R.D.Ry': 130, 'N.AB': 26.67, 'N.BC': 13.33, 'N.CD': 13.33, 'N.AE': 116.67,
      'N.EF': 93.33, 'N.FD': 216.67, 'N.BE': 70, 'N.BF': 50, 'N.CF': 100}, bookAbs=True)
case('IN-4', N_, 'Frame with two pinned supports (force method)', 'Kassimali Ex. 13.5, Fig. 13.7',
     dict(mode='frame', method='force', joints=[J('A', 0, 0, 'pin'), J('B', 0, 6), J('C', 9, 6, 'pin')],
          members=[M('A', 'B'), M('B', 'C')], loads=[dict(member='BC', type='dist', w1=50)]),
     {'R.A.Rx': 50.63, 'R.A.Ry': 258.75, 'R.C.Rx': 50.63, 'R.C.Ry': 191.25, 'end.BC.Mi': 303.75}, bookAbs=True)
case('IN-5', N_, 'Three-span beam, fixed ends, triangular and uniform load (slope-deflection)', 'Kassimali Ex. 15.2, Fig. 15.6',
     dict(mode='beam', method='slope-deflection',
          joints=[J('A', 0, sup='fixed'), J('B', 6, sup='rollerY'), J('C', 12, sup='rollerY'), J('D', 18, sup='fixed')],
          loads=[dict(type='dist', x1=0, x2=6, w1=0, w2=27), dict(type='dist', x1=6, x2=12, w1=27), dict(type='dist', x1=12, x2=18, w1=27, w2=0)]),
     {'Mend.AB': 21.6, 'Mend.BA': -70.2, 'Mend.BC': 70.2, 'Mend.CB': -70.2, 'Mend.CD': 70.2, 'Mend.DC': -21.6,
      'R.B.Ry': 143.1, 'R.A.Ry': 18.9}, bookTol=0.005)
FR8 = dict(E=200*GPa, joints=[J('A', 0, 0, 'fixed'), J('C', 0, 4), J('D', 6, 4), J('B', 6, 0, 'fixed'), J('E', 12, 4, 'pin')],
           members=[M('A', 'C', I=300e6*mm4), M('B', 'D', I=300e6*mm4), M('C', 'D', I=600e6*mm4), M('D', 'E', I=600e6*mm4)],
           loads=[dict(member='AC', type='point', a=2, P=200, angle=0), dict(member='CD', type='dist', w1=50), dict(member='DE', type='dist', w1=50)])
case('IN-6', N_, 'Frame without sidesway (slope-deflection)', 'Kassimali Ex. 15.8, Fig. 15.13', dict(mode='frame', method='slope-deflection', **FR8),
     {'Mend.AC': 92, 'Mend.CA': -115.9, 'Mend.BD': -9.7, 'Mend.DB': -19.3, 'Mend.CD': 115.9, 'Mend.DC': -186.4, 'Mend.DE': 205.7,
      'R.A.Rx': -94.03, 'R.A.Ry': 138.25, 'R.B.Rx': 7.25, 'R.B.Ry': 346.03, 'R.E.Rx': -113.23, 'R.E.Ry': 115.72}, bookTol=0.01)
FR9 = copy.deepcopy(FR8); FR9['joints'][3]['dy'] = -0.018; FR9['loads'] = []
case('IN-7', N_, 'Frame of IN-6 under an 18 mm settlement of support B only', 'Kassimali Ex. 15.9, Fig. 15.15',
     dict(mode='frame', method='slope-deflection', **FR9),
     {'Mend.AC': -73.7, 'Mend.CA': -147.3, 'Mend.BD': -12.3, 'Mend.DB': -24.5, 'Mend.CD': 147.3, 'Mend.DC': 229, 'Mend.DE': -204.5}, bookTol=0.01)
case('IN-8', N_, 'Frame with sidesway, columns of unequal height (slope-deflection)', 'Kassimali Ex. 15.10, Fig. 15.17',
     dict(mode='frame', method='slope-deflection', joints=[J('A', 0, 0, 'fixed'), J('C', 0, 7), J('D', 7, 7), J('B', 7, 2, 'fixed')],
          members=[M('A', 'C'), M('C', 'D'), M('B', 'D')], loads=[dict(member='CD', type='point', a=3, P=40)]),
     {'Mend.AC': -14.6, 'Mend.CA': -26, 'Mend.BD': 7.7, 'Mend.DB': 21.3, 'Mend.CD': 26, 'Mend.DC': -21.3}, bookTol=0.02)
case('IN-9', N_, 'Two-span beam, fixed ends (moment distribution)', 'Kassimali Ex. 16.1, Fig. 16.7',
     dict(mode='beam', method='moment-distribution', joints=[J('A', 0, sup='fixed'), J('B', 5, sup='rollerY'), J('C', 11, sup='fixed')],
          loads=[dict(type='point', x=2, P=90), dict(type='dist', x1=5, x2=11, w1=50)]),
     {'DF.BA': 0.545, 'DF.BC': 0.455, 'FEM.AB': 64.8, 'FEM.BA': -43.2, 'FEM.BC': 150, 'FEM.CB': -150,
      'Mend.CB': -174.3}, bookTol=0.005)
case('IN-10', N_, 'Three-span beam, settlement of an interior support (moment distribution)', 'Kassimali Ex. 16.5, Fig. 16.11',
     dict(mode='beam', method='moment-distribution', E=70*GPa, I=800e6*mm4,
          joints=[J('A', 0, sup='fixed'), J('B', 8, sup='rollerY', dy=-0.02), J('C', 16, sup='rollerY'), J('D', 24, sup='fixed')]),
     {'FEM.AB': 105, 'FEM.BA': 105, 'FEM.BC': -105, 'FEM.CB': -105, 'Mend.AB': 98, 'Mend.BA': 91.1, 'Mend.BC': -91,
      'Mend.CB': -56, 'Mend.CD': 56, 'Mend.DC': 28}, bookTol=0.02)
case('IN-11', N_, 'Two-span beam, different I (three-moment equation)', 'Kassimali App. D, Ex. D.1, Fig. D.3',
     dict(mode='beam', method='three-moment', E=1, joints=[J('A', 0, sup='pin'), J('B', 6, sup='rollerY'), J('C', 11, sup='rollerY')],
          members=[M('A', 'B', I=2), M('B', 'C', I=1)],
          loads=[dict(type='point', x=2, P=150), dict(type='point', x=4, P=100), dict(type='dist', x1=6, x2=11, w1=50)]),
     {'Msup.B': -189.32})
case('IN-12', N_, 'Three-span beam with settlements of all supports (three-moment equation)', 'Kassimali App. D, Ex. D.2, Fig. D.4',
     dict(mode='beam', method='three-moment', E=200*GPa, I=700e6*mm4,
          joints=[J('A', 0, sup='pin', dy=-0.010), J('B', 10, sup='rollerY', dy=-0.050), J('C', 20, sup='rollerY', dy=-0.020), J('D', 30, sup='rollerY', dy=-0.040)],
          loads=[dict(type='dist', x1=0, x2=30, w1=30)]),
     {'Msup.B': -115.2, 'Msup.C': -451.2, 'R.A.Ry': 138.5, 'R.B.Ry': 277.9, 'R.C.Ry': 378.7, 'R.D.Ry': 104.9}, bookTol=0.005)

# =================================================================== Cables and arches (module 4)
CA = 'theory/cables-arches'
ft, kip, klf = 0.3048, 4.4482216, 4.4482216/0.3048
case('CA-1', CA, 'Cable with two point loads and one known sag', 'Hibbeler Ex. 5.1, Fig. 5-2',
     dict(mode='cable-points', A=[0, 0], B=[5.5, -2], labelA='A', labelB='D',
          points=[dict(label='B', x=2, P=3), dict(label='C', x=4, P=8, y=-4)]),
     {'cab.T.CD': 6.79, 'cab.T.BC': 4.82, 'cab.T.AB': 6.90, 'cab.y.B': -2.74}, bookTol=0.005)
case('CA-2', CA, 'Cable under a uniform load per horizontal length, supports at different levels', 'Hibbeler Ex. 5.2, Fig. 5-5 (converted to SI)',
     dict(mode='cable-uniform', A=[0, 40*ft], B=[100*ft, 20*ft], w=0.85*klf, ylow=0),
     {'cab.T.A': 61.7*kip, 'cab.T.low': 36.5*kip, 'cab.T.B': 50.7*kip}, bookTol=0.005)
case('CA-3', CA, 'Parabolic three-hinged arch under a uniform load', 'Hibbeler Ex. 5.4, Fig. 5-10 (converted to SI)',
     dict(mode='arch', shape='parabolic', L=100*ft, rise=25*ft, loads=[dict(type='uniform', w=0.5*klf)],
          sections=[dict(label='D', x=25*ft)]),
     {'sec.D.N': -28.0*kip, 'sec.D.V': 0, 'sec.D.M': 0, 'R.A.Rx': 25*kip}, bookTol=0.005, zeroFloor=10)
case('CA-4', CA, 'Parabolic three-hinged arch under a point load (reference values only)', 'Constructed check, statics by hand',
     dict(mode='arch', shape='parabolic', L=20, rise=5, loads=[dict(type='point', x=5, P=100)],
          sections=[dict(label='Q', x=5), dict(label='S', x=15)]),
     {'R.A.Ry': 75, 'R.C.Ry': 25, 'R.A.Rx': 50})

os.makedirs(OUT, exist_ok=True)
for c in cases:
    json.dump(c, open(os.path.join(OUT, c['id'] + '.json'), 'w'), indent=1)
print(len(cases), 'cases written')
