# Independent check of the Design (search) cases: python3 -I tools/design_checks.py
# Steel: re-implements NSCP 2015 Ch. 5 (504, 505, 506.2, 507.2, 508.1) from the code text and searches
# data/steel-shapes.json for the lightest passing shape, without using the site's JavaScript.
import json, math, os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SH = json.load(open(os.path.join(ROOT, 'data', 'steel-shapes.json')))
E = 200000.0
SCALE = {'Ix': 1e6, 'Iy': 1e6, 'Zx': 1e3, 'Sx': 1e3, 'Zy': 1e3, 'Sy': 1e3, 'J': 1e3}
def g(s, c):
    x = s.get(c)
    return None if x is None else x * SCALE.get(c, 1)

def comp(s, Fy, KLx, KLy, lrfd=True):
    r = math.sqrt(E / Fy)
    if g(s, 'bf_2tf') > 0.56 * r or g(s, 'h_tw') > 1.49 * r: return None
    klr = max(KLx / g(s, 'rx'), KLy / g(s, 'ry'))
    Fe = math.pi ** 2 * E / klr ** 2
    Fcr = 0.658 ** (Fy / Fe) * Fy if klr <= 4.71 * r else 0.877 * Fe
    Pn = Fcr * g(s, 'A') / 1e3
    return {'klr': klr, 'Pn': Pn, 'avail': 0.9 * Pn if lrfd else Pn / 1.67}

def flex(s, Fy, Lb, Cb):
    r = math.sqrt(E / Fy)
    lpf, lrf = 0.38 * r, 1.0 * r
    if g(s, 'h_tw') > 3.76 * r: return None
    if g(s, 'bf_2tf') > lrf: return None
    Zx, Sx, ry, rts, J, ho = g(s, 'Zx'), g(s, 'Sx'), g(s, 'ry'), g(s, 'rts'), g(s, 'J'), g(s, 'ho')
    Mp, Mr = Fy * Zx, 0.7 * Fy * Sx
    Lp = 1.76 * ry * r
    jc = J / (Sx * ho)
    Lr = 1.95 * rts * E / (0.7 * Fy) * math.sqrt(jc) * math.sqrt(1 + math.sqrt(1 + 6.76 * (0.7 * Fy / (E * jc)) ** 2))
    if Lb <= Lp: Mn = Mp
    elif Lb <= Lr: Mn = min(Cb * (Mp - (Mp - Mr) * (Lb - Lp) / (Lr - Lp)), Mp)
    else:
        sl = Lb / rts
        Mn = min(Cb * math.pi ** 2 * E / sl ** 2 * math.sqrt(1 + 0.078 * jc * sl * sl) * Sx, Mp)
    bf2tf = g(s, 'bf_2tf')
    if bf2tf > lpf: Mn = min(Mn, Mp - (Mp - Mr) * (bf2tf - lpf) / (lrf - lpf))
    return Mn / 1e6

def shear(s, Fy):
    htw, Aw = g(s, 'h_tw'), g(s, 'd') * g(s, 'tw')
    if htw <= 2.24 * math.sqrt(E / Fy): return 1.0 * 0.6 * Fy * Aw / 1e3
    a, b = 1.10 * math.sqrt(5 * E / Fy), 1.37 * math.sqrt(5 * E / Fy)
    Cv = 1.0 if htw <= a else a / htw if htw <= b else 1.51 * E * 5 / (htw * htw * Fy)
    return 0.9 * 0.6 * Fy * Aw * Cv / 1e3

def lightest(types, ok, maxd=None):
    c = [s for s in SH if s['type'] in types and (maxd is None or s['d'] <= maxd) and ok(s)]
    c.sort(key=lambda s: (s['W'], s['d']))
    return (c[0]['designation'] if c else None), len(c)

def safe(f):
    def h(s):
        try: return f(s)
        except (TypeError, ZeroDivisionError, ValueError): return False
    return h

cases = []
# ST-CD1 compression LRFD, A992, KL 4.5 m both axes, Pu 1600
cases.append(('ST-CD1', lightest(['W', 'S'], safe(lambda s: (lambda c: c and c['avail'] >= 1600 and c['klr'] <= 200)(comp(s, 345, 4500, 4500))))))
# ST-CD2 compression ASD, A36, KLx 6 m, KLy 3 m, Pa 900, depth limit 310 mm
cases.append(('ST-CD2', lightest(['W'], safe(lambda s: (lambda c: c and c['avail'] >= 900 and c['klr'] <= 200)(comp(s, 248, 6000, 3000, False))), 310)))
# ST-BD1 beam flexure LRFD, A992, Lb 3 m, Cb 1.14, Mu 300, Vu 200
cases.append(('ST-BD1', lightest(['W', 'S'], safe(lambda s: (lambda m: m and 0.9 * m >= 300)(flex(s, 345, 3000, 1.14)) and shear(s, 345) >= 200))))
# ST-BD2 deflection: simple span 8 m, w 20 kN/m, L/360
cases.append(('ST-BD2', lightest(['W', 'S'], safe(lambda s: 5 * 20 * 8000 ** 4 / (384 * E * g(s, 'Ix')) <= 8000 / 360))))
# ST-BD3 shear only, LRFD, A36, Vu 600
cases.append(('ST-BD3', lightest(['W', 'S'], safe(lambda s: shear(s, 248) >= 600))))
# ST-BCD1 beam-column LRFD, A992, KL 4 m, Lb 4 m, Cb 1, Pu 800, Mux 120
def bc(s):
    c = comp(s, 345, 4000, 4000); m = flex(s, 345, 4000, 1.0)
    if not c or not m or c['klr'] > 200: return False
    Pc, Mc = c['avail'], 0.9 * m
    rr = 800 / Pc
    i = rr + 8 / 9 * (120 / Mc) if rr >= 0.2 else rr / 2 + 120 / Mc
    return i <= 1.0001
cases.append(('ST-BCD1', lightest(['W', 'S'], safe(bc))))
# ST-TD1 tension LRFD, A36 (Fy 248, Fu 400), W, 4 holes M20 in flanges (t = tf), case 7 flange, Pu 1500, L 6 m
def ten(s, holes, P, U=None, t='tf', L=None):
    hw = 22 + 2
    tt = g(s, t)
    An = g(s, 'A') - holes * hw * tt
    if U is None: U = 0.90 if g(s, 'bf') >= 2 / 3 * g(s, 'd') else 0.85
    a = min(0.9 * 248 * g(s, 'A') / 1e3, 0.75 * 400 * An * U / 1e3)
    rmin = min(x for x in [g(s, 'rx'), g(s, 'ry'), g(s, 'rz')] if x)
    return a >= P and (L is None or L / rmin <= 300)
cases.append(('ST-TD1', lightest(['W'], safe(lambda s: ten(s, 4, 1500, L=6000)))))
# ST-TD2 single angle, 1 hole M20 in the leg, U = 0.80 (Case 8, 4 or more per line), Pu 400, L 3 m
cases.append(('ST-TD2', lightest(['L'], safe(lambda s: ten(s, 1, 400, U=0.80, t='t', L=3000)))))
for name, (shape, n) in cases: print('%-8s %-14s %d pass' % (name, shape, n))

# ---- connections: smallest count or size that passes
Ab = math.pi * 20 ** 2 / 4
phiRnv = 0.75 * 372 * Ab / 1e3                        # A325-N, one plane (Table 510.3.2 as printed)
print('BT-D1    bolts per line', math.ceil(500 / phiRnv / 2), '(Vu 500, 2 lines)')
def ecc(rows, cols=2, p=75, gg=100, P=150, ex=200):
    pts = [((c - (cols - 1) / 2) * gg, (r - (rows - 1) / 2) * p) for r in range(rows) for c in range(cols)]
    J = sum(x * x + y * y for x, y in pts); M = P * ex
    return max(math.hypot(M * y / J, P / len(pts) + M * abs(x) / J) for x, y in pts)
print('BT-D2    rows', next(r for r in range(1, 21) if ecc(r) <= phiRnv), 'R = %.3f' % ecc(4))
slip = 0.35 * 1.13 * 1.0 * 142 / 1.5                  # Class A, Du, hf std, Tb M20 A325, ASD service
print('BT-D3    bolts per line', math.ceil(math.ceil(300 / slip) / 2), 'slip Rn/Omega per bolt %.3f' % slip)
phirn = lambda w: 0.75 * 0.6 * 480 * 0.707 * w        # N/mm, E70
print('WD-D1    fillet', next(w for w in [3, 5, 6, 8, 10, 12] if 2 * 150 * phirn(w) >= 300e3 and w >= 5), 'mm (w,min 5, w,max 8 for t = 10)')
print('WD-D2    length', next(L for L in range(10, 2001, 10) if 2 * L * phirn(6) >= 300e3), 'mm each, 6 mm fillets')

# ---- prestressed, Design (NSCP 2015 Tables 424.5.2.1, 424.5.3.1, 424.5.3.2, 424.5.4.1; Magnel by brute force)
b, h, fc, fci, fpi, R, Lsp = 300.0, 750.0, 40.0, 30.0, 1300.0, 0.82, 12.0
A_ = b * h; I_ = b * h ** 3 / 12; S_ = I_ / (h / 2)
Mg = 24 * A_ / 1e6 * Lsp ** 2 / 8 * 1e6; Mt = (24 * A_ / 1e6 + 5 + 10) * Lsp ** 2 / 8 * 1e6
fti, fcii, fcs, ft = 0.25 * math.sqrt(fci), 0.60 * fci, 0.60 * fc, 0.62 * math.sqrt(fc)
print('PS-D1    St,req %.0f  Sb,req %.0f  (St = Sb = %.0f)' % ((Mt - R * Mg) / (R * fti + fcs), (Mt - R * Mg) / (ft + R * fcii), S_))
def okP(P, e):
    Pe = R * P
    top_t = -P / A_ + P * e / S_ - Mg / S_; bot_t = -P / A_ - P * e / S_ + Mg / S_
    top_s = -Pe / A_ + Pe * e / S_ - Mt / S_; bot_s = -Pe / A_ - Pe * e / S_ + Mt / S_
    return top_t <= fti + 1e-9 and bot_t >= -fcii and top_s >= -fcs and bot_s <= ft + 1e-9
best = min((P, e) for e in range(-275, 276) for P in [x * 1000.0 for x in range(300, 2000)] if okP(P, e))
print('PS-D1    least Pi %.0f kN at e = %d mm (1 kN grid)' % (best[0] / 1e3, best[1]))
n = math.ceil(best[0] / fpi / 98.7); print('PS-D1    strands', n, 'Aps %.1f, Pi %.2f kN, e = 275 ok:' % (n * 98.7, n * 98.7 * fpi / 1e3), okP(n * 98.7 * fpi, 275))
# PS-D2 flexure: fewest 98.7 mm2 strands, bonded, fpu 1860, fpy/fpu 0.90 (gp 0.28), b 300, dp 650, f'c 40, Mu 900
def phiMn(n):
    Aps = n * 98.7; b1 = 0.85 - 0.05 * (40 - 28) / 7; rp = Aps / (300 * 650)
    fps = 1860 * (1 - 0.28 / b1 * rp * 1860 / 40); a = Aps * fps / (0.85 * 40 * 300); c = a / b1; et = 0.003 * (650 - c) / c
    phi = 0.9 if et >= 0.005 else 0.65 + 0.25 * (et - 0.002) / 0.003
    return phi * Aps * fps * (650 - a / 2) / 1e6
print('PS-D2    strands', next(n for n in range(1, 80) if phiMn(n) >= 900), 'phiMn %.2f' % phiMn(11))
