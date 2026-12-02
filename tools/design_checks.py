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
    if s['type'] in ('C', 'MC'): J = J * ho / 2 * math.sqrt(g(s, 'Iy') / (s['Cw'] * 1e9))   # J c, Eq. 506.2-8b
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
    if s['type'] in ('W', 'M', 'S', 'HP') and htw <= 2.24 * math.sqrt(E / Fy): return 1.0 * 0.6 * Fy * Aw / 1e3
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
IC = ['W', 'M', 'S', 'HP', 'C', 'MC']
OPEN = IC + ['WT', 'MT', 'ST', '2L', 'L']
cases.append(('ST-BD1', lightest(IC, safe(lambda s: (lambda m: m and 0.9 * m >= 300)(flex(s, 345, 3000, 1.14)) and shear(s, 345) >= 200))))
# ST-BD2 deflection: simple span 8 m, w 20 kN/m, L/360
cases.append(('ST-BD2', lightest(OPEN, safe(lambda s: 5 * 20 * 8000 ** 4 / (384 * E * g(s, 'Ix')) <= 8000 / 360))))
# ST-BD3 shear only, LRFD, A36, Vu 600
cases.append(('ST-BD3', lightest(['W', 'M', 'S', 'HP'], safe(lambda s: shear(s, 248) >= 600))))
# ST-BCD1 beam-column LRFD, A992, KL 4 m, Lb 4 m, Cb 1, Pu 800, Mux 120
def bc(s):
    c = comp(s, 345, 4000, 4000); m = flex(s, 345, 4000, 1.0)
    if not c or not m or c['klr'] > 200: return False
    Pc, Mc = c['avail'], 0.9 * m
    rr = 800 / Pc
    i = rr + 8 / 9 * (120 / Mc) if rr >= 0.2 else rr / 2 + 120 / Mc
    return i <= 1.0001
cases.append(('ST-BCD1', lightest(['W', 'M', 'S', 'HP'], safe(bc))))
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
# ST-TD3 double angles (2L), 2 holes M20 (one in each angle, t = leg), Case 2 with x̄ = x of one angle (from the
# back of the connected leg) and l = 150 mm, Pu 600, L 4 m. ST-TD4 tees (WT), 4 holes M20 in the flange (t = tf),
# Case 2 with x̄ = y (flange face to centroid), l = 150 mm, Pu 800, L 4 m.
cases.append(('ST-TD3', lightest(['2L'], safe(lambda s: ten(s, 2, 600, U=1 - g(s, 'x') / 150, t='t', L=4000)))))
cases.append(('ST-TD4', lightest(['WT'], safe(lambda s: ten(s, 4, 800, U=1 - g(s, 'y') / 150, t='tf', L=4000)))))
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

# ---- base plates, Design (510.8, phi_c 0.65 as printed; cantilever method)
def plate(P, d, bf, fc, Fy, ped=None):
    A1 = P * 1e3 / (0.65 * (1.7 if ped else 0.85) * fc); D = (0.95 * d - 0.8 * bf) / 2
    up = lambda x: math.ceil(x / 10 - 1e-9) * 10
    N = up(max(math.sqrt(A1) + D, d + 50)); B = up(max(A1 / N, bf + 50))
    while True:
        Pp = 0.85 * fc * B * N * (min(math.sqrt(ped * ped / (B * N)), 2) if ped else 1)
        if 0.65 * Pp >= P * 1e3: break
        if B <= N: B += 10
        else: N += 10
    X = min(4 * d * bf / (d + bf) ** 2 * P * 1e3 / (0.65 * Pp), 1); lam = min(2 * math.sqrt(X) / (1 + math.sqrt(1 - X)), 1)
    l = max((N - 0.95 * d) / 2, (B - 0.8 * bf) / 2, lam * math.sqrt(d * bf) / 4)
    return N, B, l * math.sqrt(2 * P * 1e3 / (0.9 * Fy * B * N))
print('BP-D1    N, B, t = %d, %d, %.3f' % plate(1500, 254, 254, 21, 248))
print('BP-D2    N, B, t = %d, %d, %.3f' % plate(1500, 254, 254, 21, 248, 600))

# ---- footings, Design with "Find h" (413.3.1.1, 413.2.7.2, Table 422.6.5.2; Table 420.6.1.3.1 cover 75 mm)
def iso(h, PD=800, PL=600, c=400, qa=200, Df=1.5, fc=21, db=20):
    d = h - 75 - db; qe = qa - 24 * h / 1e3 - 18 * (Df - h / 1e3)
    B = math.ceil(math.sqrt((PD + PL) / qe) / 0.1 - 1e-9) * 0.1; Pu = max(1.4 * PD, 1.2 * PD + 1.6 * PL); qu = Pu / B ** 2
    V1 = qu * B * ((B - c / 1e3) / 2 - d / 1e3); pV1 = 0.75 * 0.17 * math.sqrt(fc) * B * 1e3 * d / 1e3
    bo = 4 * (c + d); V2 = qu * (B ** 2 - ((c + d) / 1e3) ** 2)
    vc = min(0.33, 0.17 * 3, 0.083 * (2 + 40 * d / bo)) * math.sqrt(fc); pV2 = 0.75 * vc * bo * d / 1e3
    return d >= 150 and V1 <= pV1 and V2 <= pV2 * 1.0001
print('FD-ID1   isolated, least h =', next(h for h in range(250, 3000, 25) if iso(h)), 'mm')
def wall(h, wD=180, wL=120, t=300, qa=190, Df=1.2, fc=21, db=16):
    d = h - 75 - db / 2; qe = qa - 24 * h / 1e3 - 18 * (Df - h / 1e3)
    B = math.ceil((wD + wL) / qe / 0.1 - 1e-9) * 0.1; qu = max(1.4 * wD, 1.2 * wD + 1.6 * wL) / B
    return d >= 150 and qu * ((B - t / 1e3) / 2 - d / 1e3) <= 0.75 * 0.17 * math.sqrt(fc) * d
print('FD-WD1   wall, least h =', next(h for h in range(225, 3000, 25) if wall(h)), 'mm')

# ---- mat, Design: least h for two-way shear at every column (rigid mat, factored 1.4D, interior column 8)
def mat_ok(h, c=500, fc=28, cover=75, db=25):
    d = h - cover - db; xs, ys = [-4.5, 0, 4.5], [7.5, 2.5, -2.5, -7.5]; Q = [[400, 500, 450], [1500, 1500, 1200], [1500, 1500, 1200], [400, 500, 350]]
    cols = [(x, y, 1.4 * Q[i][j]) for i, y in enumerate(ys) for j, x in enumerate(xs)]; B, L = 10, 16
    S = sum(p for *_, p in cols); Mx = sum(p * y for _, y, p in cols); My = sum(p * x for x, _, p in cols)
    q = lambda x, y: S / (B * L) + My * x / (L * B ** 3 / 12) + Mx * y / (B * L ** 3 / 12)
    for x, y, P in cols:   # every column of this preset has a full perimeter at these depths except the corner/edge rows, checked the same way
        a = (c + d) / 1e3; x0, x1, y0, y1 = max(x - a / 2, -B / 2), min(x + a / 2, B / 2), max(y - a / 2, -L / 2), min(y + a / 2, L / 2)
        cut = [x - a / 2 < -B / 2, x + a / 2 > B / 2, y - a / 2 < -L / 2, y + a / 2 > L / 2]; free = 4 - sum(cut)
        bo = ((0 if cut[0] else y1 - y0) + (0 if cut[1] else y1 - y0) + (0 if cut[2] else x1 - x0) + (0 if cut[3] else x1 - x0)) * 1e3
        al = 40 if free == 4 else 30 if free == 3 else 20
        vc = min(0.33, 0.17 * 3, 0.083 * (2 + al * d / bo)) * math.sqrt(fc)
        if P - q(x, y) * (x1 - x0) * (y1 - y0) > 0.75 * vc * bo * d / 1e3: return False
    return True
print('MAT-D1   least h =', next(h for h in range(300, 3000, 25) if mat_ok(h)), 'mm')

# ---- pile cap, Design: least d (4 piles at 1.2 m, 0.4 m round, 2 x 2 m cap, 500 mm column, Pu 3200, f'c 28)
def cap_ok(d, fc=28, Pu=3200, Muy=240):
    R = [Pu / 4 + s * Muy * 0.6 / (4 * 0.36) for s in (1, 1, -1, -1)]
    frac = lambda edge: min(max((0.6 + 0.2 - edge) / 0.4, 0), 1)     # share of a 0.4 m pile beyond a section at 'edge'
    V1 = 2 * max(R) * frac(0.25 + d / 1e3); pV1 = 0.75 * 0.17 * math.sqrt(fc) * 2000 * d / 1e3
    V2 = sum(R) * frac(0.25 + d / 2e3); bo = 4 * (500 + d); pV2 = 0.75 * min(0.33, 0.51, 0.083 * (2 + 40 * d / bo)) * math.sqrt(fc) * bo * d / 1e3
    return d >= 300 and V1 <= pV1 and V2 <= pV2
print('PC-D1    least d =', next(d for d in range(300, 3000, 25) if cap_ok(d)), 'mm')

# ---- retaining wall, Design: H 5 m, proportions 0.1H base/toe/stem bottom, stem top 300; heel for FS 2 / 1.5, qa 200, middle third
def wall_ok(heel, H=5.0, g=18, phi=30, mu=0.55, gc=24, qa=200):
    hb, toe, tt, tb = 0.5, 0.5, 0.3, 0.5; hs = H - hb; B = toe + tb + heel; Ka = math.tan(math.radians(45 - phi / 2)) ** 2
    Pa = 0.5 * g * H * H * Ka; Mo = Pa * H / 3
    W = [(tt * hs * gc, toe + tb - tt / 2), ((tb - tt) * hs / 2 * gc, toe + 2 * (tb - tt) / 3), (B * hb * gc, B / 2), (heel * hs * g, toe + tb + heel / 2)]
    V = sum(w for w, _ in W); Mr = sum(w * x for w, x in W); xb = (Mr - Mo) / V; e = B / 2 - xb
    qmax = V / B * (1 + 6 * e / B)
    return Mr / Mo >= 2 and mu * V / Pa >= 1.5 and e <= B / 6 and qmax <= qa
print('RW-P1    heel =', next(k * 0.05 for k in range(1, 200) if wall_ok(k * 0.05)), 'm')

# ---- bearing, solve for B (Terzaghi square on sand, phi 30: Nq 22.46, Ng 19.13; Df 1, FS 3, Q 400)
print('FD-BS1   B =', next(k * 0.05 for k in range(1, 400) if 400 / (k * 0.05) ** 2 <= (18 * 22.46 + 0.4 * 18 * k * 0.05 * 19.13) / 3), 'm')

# ---- pile, solve for L (0.4 m round in sand: Qp 629.13, fmax 70.505 below 15D; FS 3, Q 500)
qs = lambda L: math.pi * 0.4 * (0.5 * 70.505 * min(L, 6) + 70.505 * max(L - 6, 0))
print('PL-L1    L =', next(k * 0.5 for k in range(1, 41) if (629.13 + qs(k * 0.5)) / 3 >= 500), 'm')

# ---- settlement, solve for q0 (elastic is linear in q0; ST-1 gives 12.597 mm at 150 kPa)
print('ST-Q1    q0 = %.2f kPa' % (150 * 25 / 12.596587508565703))

# ---- steel open sections (NSCP 2015 505.4, 505.5, 505.6, 506.2 channels, 506.9, 506.10, 507.4), analysis values
# Written from the code text; shape data from data/steel-shapes.json. Units N, mm, MPa; printed kN and kN·m.
G = 77200.0
SC2 = dict(SCALE, Iy=1e6, Ix=1e6, J=1e3, Cw=1e9, Sw=1e3)
def h(s, c):
    x = s.get(c)
    return None if x is None else x * SC2.get(c, 1)
def shape(n): return next(s for s in SH if s['designation'] == n)
def fcr(Fe, Fy): return 0.658 ** (Fy / Fe) * Fy if Fe >= 0.44 * Fy else 0.877 * Fe
def euler(klr): return math.pi ** 2 * E / klr ** 2
def lower(a, b, H): return (a + b) / (2 * H) * (1 - math.sqrt(1 - 4 * a * b * H / (a + b) ** 2))

def comp_open(n, Fy, KLx, KLy, KLz=None, conn=None, a=None):
    """Tees, double angles and channels. Returns (Fcr, Pn kN, phiPn, Pn/Omega)."""
    s = shape(n); A, rx, ry, J, ro, H = h(s, 'A'), h(s, 'rx'), h(s, 'ry'), h(s, 'J'), h(s, 'ro'), h(s, 'H')
    klrx, klry = KLx / rx, KLy / ry
    if s['type'] == '2L' and conn:
        ri, rib = h(s, 'ri'), h(s, 'rib')
        if conn == 'snug': klry = math.sqrt(klry ** 2 + (a / ri) ** 2)                      # Eq. 505.6-1
        else:
            al = (2 * h(s, 'x') + h(s, 'gap')) / (2 * rib)                                  # Eq. 505.6-2
            klry = math.sqrt(klry ** 2 + 0.82 * al ** 2 / (1 + al ** 2) * (a / rib) ** 2)
    if s['type'] in ('C', 'MC'):
        Fex = euler(klrx)
        Fez = (math.pi ** 2 * E * h(s, 'Cw') / KLz ** 2 + G * J) / (A * ro ** 2)             # Eq. 505.4-9
        F = min(fcr(euler(klry), Fy), fcr(lower(Fex, Fez, H), Fy))                         # 505.3 about y; 505.4(b), x symmetric
    else:
        Fcry, Fcrz = fcr(euler(klry), Fy), G * J / (A * ro ** 2)                             # Eqs. 505.4-2, 505.4-3
        F = min(fcr(euler(klrx), Fy), lower(Fcry, Fcrz, H))
    Pn = F * A / 1e3
    return F, Pn, 0.9 * Pn, Pn / 1.67

def comp_angle(n, Fy, L, conn='long', box=False):
    """Single angle, Section 505.5. conn: leg connected ('long' or 'short')."""
    s = shape(n); bl, bs = max(h(s, 'b'), h(s, 'd')), min(h(s, 'b'), h(s, 'd'))
    rs = sorted([h(s, 'rx'), h(s, 'ry')])
    r = rs[0] if conn == 'long' else rs[1]   # axis parallel to the long leg has the smaller r
    lr = L / r
    if not box: klr = 72 + 0.75 * lr if lr <= 80 else min(32 + 1.25 * lr, 200)
    else: klr = 60 + 0.8 * lr if lr <= 75 else min(45 + lr, 200)
    if conn == 'short' and bl > bs:
        klr = max(klr + (4 if not box else 6) * ((bl / bs) ** 2 - 1), (0.95 if not box else 0.82) * L / h(s, 'rz'))
    F = fcr(euler(klr), Fy); Pn = F * h(s, 'A') / 1e3
    return klr, F, Pn, 0.9 * Pn

def flex_tee(n, Fy, Lb, stem='tension'):
    s = shape(n); Sx, Zx, Iy, J, d = h(s, 'Sx'), h(s, 'Zx'), h(s, 'Iy'), h(s, 'J'), h(s, 'd')
    My = Fy * Sx; Mp = min(Fy * Zx, 1.6 * My if stem == 'tension' else My)            # Eqs. 506.9-2, 506.9-3
    B = (1 if stem == 'tension' else -1) * 2.3 * d / Lb * math.sqrt(Iy / J)            # Eq. 506.9-5
    Mcr = math.pi * math.sqrt(E * Iy * G * J) / Lb * (B + math.sqrt(1 + B * B))        # Eq. 506.9-4
    Mn = min(Mp, Mcr)
    if stem == 'tension' and s['type'] != '2L':                                        # flange local buckling, 506.9.3
        lam, r = h(s, 'bf_2tf'), math.sqrt(E / Fy)
        if lam > 0.38 * r:
            F = Fy * (1.19 - 0.50 * lam * math.sqrt(Fy / E)) if lam <= 1.0 * r else 0.69 * E / lam ** 2
            Mn = min(Mn, F * h(s, 'Ix') / h(s, 'y'))
    return Mp / 1e6, Mcr / 1e6, Mn / 1e6

def flex_angle(n, Fy, Lb, Cb=1.0, axis='geo', toe='compression'):
    """Equal-leg single angle, Section 506.10."""
    s = shape(n); b, t = h(s, 'b'), h(s, 't'); Cb = min(Cb, 1.5)
    S = h(s, 'Sw') if axis == 'principal' else h(s, 'Sx')
    f = 0.8 if axis == 'geo' else 1.0
    My = f * Fy * S; Mn = 1.5 * My                                                     # 506.10.1
    if axis == 'principal': Me = 0.46 * E * b * b * t * t * Cb / Lb                    # Eq. 506.10-5
    elif axis != 'cont':
        root = math.sqrt(1 + 0.78 * (Lb * t / b ** 2) ** 2)
        Me = 0.66 * E * b ** 4 * t * Cb / Lb ** 2 * (root - 1 if toe == 'compression' or axis == 'principal' else root + 1)
        if axis == 'geoR': Me *= 1.25
    else: Me = None
    if Me:
        Mn = min(Mn, (0.92 - 0.17 * Me / My) * Me if Me <= My else min((1.92 - 1.17 * math.sqrt(My / Me)) * My, 1.5 * My))
    if toe == 'compression' or axis == 'principal':                                    # leg local buckling, 506.10.3
        lam, r = b / t, math.sqrt(E / Fy)
        if lam > 0.54 * r: Mn = min(Mn, Fy * f * S * (2.43 - 1.72 * lam * math.sqrt(Fy / E)) if lam <= 0.91 * r else 0.71 * E / lam ** 2 * f * S)
    return Me and Me / 1e6, Mn / 1e6

def shear_angle(n, Fy):
    s = shape(n); b, t = h(s, 'b'), h(s, 't'); kv = 1.2                                # Section 507.4
    a, c = 1.10 * math.sqrt(kv * E / Fy), 1.37 * math.sqrt(kv * E / Fy); bt = b / t
    Cv = 1.0 if bt <= a else a / bt if bt <= c else 1.51 * E * kv / (bt * bt * Fy)
    Vn = 0.6 * Fy * b * t * Cv / 1e3
    return Vn, 0.9 * Vn

print()
fm = lambda xs: '  '.join('%.5g' % x for x in xs)
print('ST-C5    WT125x36.5 A992 KLx 1.5 m KLy 4 m      Fcr Pn phiPn Pn/O ', fm(comp_open('WT125x36.5', 345, 1500, 4000)))
print('ST-C6    2L102x102x10x9 A36 KL 2/4 m snug 0.6 m  ', fm(comp_open('2L102x102x10x9', 248, 2000, 4000, conn='snug', a=600)))
print('ST-C7    same, welded connectors                 ', fm(comp_open('2L102x102x10x9', 248, 2000, 4000, conn='welded', a=600)))
print('ST-C8    C250x30 A36 KLx 3 m KLy 1 m KLz 3 m     ', fm(comp_open('C250x30', 248, 3000, 1000, KLz=3000)))
print('ST-C9    L102x102x10 A36 L 2.5 m planar          KL/r Fcr Pn phiPn ', fm(comp_angle('L102x102x10', 248, 2500)))
print('ST-C10   L153x102x13 A36 L 2 m short leg planar  ', fm(comp_angle('L153x102x13', 248, 2000, 'short')))
print('ST-C11   L153x102x13 A36 L 2 m short leg box     ', fm(comp_angle('L153x102x13', 248, 2000, 'short', box=True)))
print('ST-B7    WT125x36.5 A992 Lb 3 m stem tension     Mp Mcr Mn ', fm(flex_tee('WT125x36.5', 345, 3000)))
print('ST-B8     same, stem in compression               ', fm(flex_tee('WT125x36.5', 345, 3000, 'compression')))
print('ST-B9     2L102x102x10x9 A36 Lb 3 m stem tension  ', fm(flex_tee('2L102x102x10x9', 248, 3000)))
print('ST-B11    L102x102x10 A36 Lb 2 m geo, toe comp    Me Mn ', fm(flex_angle('L102x102x10', 248, 2000)))
print('ST-B12    same, toe in tension                    ', fm(flex_angle('L102x102x10', 248, 2000, toe='tension')))
print('ST-B13    same, restrained at max moment          ', fm(flex_angle('L102x102x10', 248, 2000, axis='geoR')))
print('ST-B14    same, major principal axis, Cb 1.3      ', fm(flex_angle('L102x102x10', 248, 2000, 1.3, 'principal')))
print('ST-B15    L102x102x10 A36 shear                   Vn phiVn ', fm(shear_angle('L102x102x10', 248)))
print('ST-B10    C250x30 A36 Lb 3 m Cb 1                 Mn ', '%.5g' % flex(shape('C250x30'), 248, 3000, 1.0))
# Design searches with the open-section types
print('ST-CD4   lightest WT, A992, KL 3 m, Pu 400       ', lightest(['WT'], safe(lambda s: comp_open(s['designation'], 345, 3000, 3000)[2] >= 400 and not (h(s, 'bf_2tf') > 0.56 * math.sqrt(E / 345) or h(s, 'h_tw') > 0.75 * math.sqrt(E / 345)) and 3000 / min(h(s, 'rx'), h(s, 'ry')) <= 200)))
print('ST-CD5   lightest L, A36, L 2.5 m planar, Pu 150 ', lightest(['L'], safe(lambda s: max(h(s, 'b'), h(s, 'd')) / h(s, 't') <= 0.45 * math.sqrt(E / 248) and (h(s, 'b') == h(s, 'd') or max(h(s, 'b'), h(s, 'd')) / min(h(s, 'b'), h(s, 'd')) <= 1.7 + 1e-9) and comp_angle(s['designation'], 248, 2500)[3] >= 150)))
print('ST-BD4   lightest WT, A992, Lb 3 m stem tension, Mu 30', lightest(['WT', 'MT', 'ST'], safe(lambda s: 0.9 * flex_tee(s['designation'], 345, 3000)[2] >= 30)))
