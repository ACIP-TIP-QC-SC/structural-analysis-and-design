#!/usr/bin/env python3
"""Independent reference solver for the Structural Theory hand-off (all phases, T0 to T5).

For every case in cases/*.json it computes, without using any site code:
  * determinacy: Kassimali's counts (beams/frames 3m + r vs 3j + ec; trusses m + r vs 2j) and the
    rank of the equilibrium matrix (catches geometric instability the counts miss);
  * reactions, member end forces, and N, V, M along every member, by a plane-frame stiffness
    solve (statically determinate results do not depend on EA or EI);
  * truss member forces (tension +);
  * section values, maximum and minimum moments and their locations.
Phases T2 to T5 (run_deflection, run_influence, run_approximate, run_indeterminate, run_cable):
  * deflections and indeterminate structures by the same stiffness solve with the real E, I, A, support
    settlements and member elongations (temperature, fabrication), extra joints at the asked points;
  * influence lines by moving a unit load (through stringers or panel points where the deck says so) and
    solving the statics each time; moving loads by superposition over the line, wheel series by trying
    every axle at every kink, the absolute maximum by brute force over the load position;
  * the portal and cantilever methods as the equilibrium matrix of the frame with hinges at every member
    midpoint plus the method's shear or axial-force assumptions (solved together; the residual must be zero);
  * cables and three-hinged arches by statics (cable shape = chord - M/H).
It then compares each value in the case's "expect" (book answers, as printed) at the case's
tolerance, and prints every value the site must reproduce at 0.2% ("ref").

Usage: python3 tools/theory_reference.py [cases_dir] [--json out.json]
Needs numpy.
"""
import sys, os, json, glob, math
import numpy as np

GP, GW = np.polynomial.legendre.leggauss(10)

# Support codes: restrained global (x, y, rotation); 'inclined' handled separately.
SUP = {'free': (0, 0, 0), 'pin': (1, 1, 0), 'rollerY': (0, 1, 0), 'rollerX': (1, 0, 0),
       'fixed': (1, 1, 1), 'guidedX': (0, 1, 1), 'guidedY': (1, 0, 1)}

def num(v, d=0.0):
    return d if v is None or v == '' else float(v)

# ------------------------------------------------------------------ model
class Model:
    def __init__(self, inp):
        self.mode = inp.get('mode', 'frame')
        J = inp['joints']
        self.jid = [str(j['id']) for j in J]
        self.idx = {k: n for n, k in enumerate(self.jid)}
        self.xy = np.array([[num(j.get('x')), num(j.get('y'))] for j in J])
        self.J = J
        mems = inp.get('members')
        if self.mode == 'beam' and not mems:            # beam: members between consecutive joints
            order = sorted(range(len(J)), key=lambda n: self.xy[n, 0])
            mems = [{'i': self.jid[a], 'j': self.jid[b]} for a, b in zip(order, order[1:])]
        self.M = []
        for k, m in enumerate(mems):
            i, j = self.idx[str(m['i'])], self.idx[str(m['j'])]
            d = self.xy[j] - self.xy[i]; L = math.hypot(*d)
            typ = 'truss' if self.mode == 'truss' else m.get('type', 'frame')
            rel = m.get('release', 'none')
            ri, rj = rel in ('i', 'both'), rel in ('j', 'both')
            if typ == 'frame':
                if J[i].get('hinge'): ri = True
                if J[j].get('hinge'): rj = True
            self.M.append(dict(id=str(m.get('id') or (self.jid[i] + self.jid[j])), i=i, j=j, L=L,
                               c=d[0]/L, s=d[1]/L, type=typ, ri=ri, rj=rj, loads=[]))
        self.mid = {m['id']: n for n, m in enumerate(self.M)}
        self._loads(inp.get('loads', []))

    def _loads(self, loads):
        """Member loads in local components: ('py'|'px', a, P), ('m', a, C ccw), ('wy'|'wx', a, b, w1, w2)."""
        for ld in loads:
            if self.mode == 'beam' and 'member' not in ld:
                self._beam_load(ld); continue
            m = self.M[self.mid[str(ld['member'])]]
            self._member_load(m, ld)

    def _dir(self, m, ld):
        ang = math.radians(num(ld.get('angle'), -90.0))
        if ld.get('dir', 'global') == 'local':
            return math.cos(ang), math.sin(ang)                        # already local
        gx, gy = math.cos(ang), math.sin(ang)
        return gx*m['c'] + gy*m['s'], -gx*m['s'] + gy*m['c']          # global -> local

    def _member_load(self, m, ld, a=None, b=None):
        t = ld['type']
        if t == 'point':
            ux, uy = self._dir(m, ld); P = num(ld['P']); a = num(ld.get('a')) if a is None else a
            m['loads'] += [('px', a, P*ux), ('py', a, P*uy)]
        elif t == 'couple':
            a = num(ld.get('a')) if a is None else a
            m['loads'].append(('m', a, num(ld['C'])))
        elif t == 'dist':
            ux, uy = self._dir(m, ld)
            a = num(ld.get('a')) if a is None else a
            b = (num(ld.get('b'), m['L']) if ld.get('b') not in (None, '') else m['L']) if b is None else b
            w1 = num(ld['w1']); w2 = num(ld.get('w2'), w1) if ld.get('w2') not in (None, '') else w1
            if ld.get('per') == 'projected' and ld.get('dir', 'global') == 'global':
                ang = math.radians(num(ld.get('angle'), -90.0))
                # load per horizontal (vertical loads) or vertical (horizontal loads) projection
                f = abs(m['c']) if abs(math.sin(ang)) > 0.5 else abs(m['s'])
                w1 *= f; w2 *= f
            m['loads'] += [('wx', a, b, w1*ux, w2*ux), ('wy', a, b, w1*uy, w2*uy)]
        else:
            raise ValueError(t)

    def _beam_load(self, ld):
        """Beam mode: positions are global x; split over members."""
        t = ld['type']
        for m in self.M:
            x0 = self.xy[m['i'], 0]; x1 = self.xy[m['j'], 0]
            if t in ('point', 'couple'):
                x = num(ld['x'])
                last = m is max(self.M, key=lambda q: self.xy[q['j'], 0])
                if x0 - 1e-9 <= x < x1 - 1e-9 or (last and abs(x - x1) < 1e-9):
                    self._member_load(m, ld, a=x - x0); return
            else:
                xa, xb = num(ld['x1']), num(ld['x2'])
                lo, hi = max(xa, x0), min(xb, x1)
                if hi - lo > 1e-12:
                    w = lambda x: num(ld['w1']) + (num(ld.get('w2'), num(ld['w1'])) - num(ld['w1']))*(x - xa)/(xb - xa)
                    self._member_load(m, dict(ld, w1=w(lo), w2=w(hi)), a=lo - x0, b=hi - x0)
        if t in ('point', 'couple'):
            # load exactly at an end joint with no member starting there: joint load
            n = int(np.argmin(abs(self.xy[:, 0] - num(ld['x']))))
            raise ValueError('beam load off the beam at x=%s' % ld['x'])

    # ------------------------------------------------------------ supports
    def restraints(self, n):
        j = self.J[n]; s = j.get('support', 'free')
        if s == 'inclined':
            return 'incl'
        return SUP[s]

# ------------------------------------------------------------------ determinacy
def determinacy(md):
    nj = len(md.J)
    r = 0
    for n in range(nj):
        rs = md.restraints(n)
        r += 1 if rs == 'incl' else sum(rs)
    m = len(md.M)
    out = {'m': m, 'j': nj, 'r': r}
    if md.mode == 'truss':
        out['lhs'] = m + r; out['rhs'] = 2*nj
    else:
        ec = 0
        for n in range(nj):
            ends = [(mm, 'i') for mm in md.M if mm['i'] == n] + [(mm, 'j') for mm in md.M if mm['j'] == n]
            fr = [(mm, e) for mm, e in ends if mm['type'] == 'frame']
            if not fr: continue
            rel = sum(1 for mm, e in fr if (mm['ri'] if e == 'i' else mm['rj']))
            rs = md.restraints(n); rot = rs != 'incl' and rs[2] == 1
            if rel == len(fr) and not rot:
                ec += len(fr) - 1
            else:
                ec += rel
        out['ec'] = ec
        out['lhs'] = 3*m + r; out['rhs'] = 3*nj + ec
    # equilibrium matrix: rows joint (Fx, Fy, M), columns reactions + basic forces
    cols = []
    def col(): return np.zeros(3*nj)
    for n in range(nj):
        rs = md.restraints(n)
        if rs == 'incl':
            a = math.radians(num(md.J[n].get('angle')))
            v = col(); v[3*n] = -math.sin(a); v[3*n+1] = math.cos(a); cols.append(v)
        else:
            for d in range(3):
                if rs[d]:
                    v = col(); v[3*n+d] = 1; cols.append(v)
    for mm in md.M:
        i, j, L, c, s = mm['i'], mm['j'], mm['L'], mm['c'], mm['s']
        e = np.array([c, s]); nrm = np.array([-s, c])
        v = col()                        # axial tension N: member pulls joints toward each other
        v[3*i:3*i+2] += e; v[3*j:3*j+2] -= e; cols.append(v)
        if mm['type'] == 'frame':
            for end in ('i', 'j'):
                if (mm['ri'] if end == 'i' else mm['rj']): continue
                v = col()                # unit ccw end moment acting ON the member at this end
                k = i if end == 'i' else j
                v[3*k+2] -= 1            # joint receives the opposite
                # shears on member: F_in = +(mi+mj)/L, F_jn = -(mi+mj)/L; joints get the opposite
                v[3*i:3*i+2] -= nrm / L; v[3*j:3*j+2] += nrm / L
                cols.append(v)
    B = np.array(cols).T
    md._B_full = B
    # A joint's moment equation that involves nothing (every frame end there released, no rotational
    # restraint, or truss members only) is dropped: those are Kassimali's equations of condition.
    # A force equation is never dropped: an all-zero force row means a load there cannot be carried.
    rows = [k for k in range(3*nj) if k % 3 != 2 or np.any(abs(B[k]) > 1e-12)]
    md._rows = rows
    B = B[rows]
    rank = np.linalg.matrix_rank(B, tol=1e-9*max(1, abs(B).max()))
    ne, nu = len(rows), B.shape[1]
    out.update(equations=ne, unknowns=nu, rank=int(rank))
    if rank < ne:
        out['status'] = 'unstable'
        out['geometric'] = out['lhs'] >= out['rhs']      # counts say enough, arrangement fails
    else:
        out['status'] = 'determinate' if nu == ne else 'indeterminate'
        out['degree'] = nu - ne
    return out

# ------------------------------------------------------------------ statics solve (hand-off 4.6)
def simple_beam(mm):
    """Forces the imaginary supports (pin at i, transverse roller at j, all axial at i) exert on the member."""
    L = mm['L']; Py = Px = Mo = 0.0
    for it in mm['loads']:
        k = it[0]
        if k == 'py': Py += it[2]; Mo += it[2]*it[1]
        elif k == 'px': Px += it[2]
        elif k == 'm': Mo += it[2]
        elif k in ('wx', 'wy'):
            for w, x in triangle_parts(it[1], it[2], it[3], it[4]):
                if k == 'wy': Py += w; Mo += w*x
                else: Px += w
    Rjy = -Mo/L; Riy = -Py - Rjy; Rix = -Px
    return np.array([Rix, Riy, 0.0, 0.0, Rjy, 0.0])

def solve_statics(md):
    nj = len(md.J)
    P = np.zeros(3*nj)
    for n, j in enumerate(md.J):
        P[3*n] += num(j.get('FX')); P[3*n+1] += num(j.get('FY')); P[3*n+2] += num(j.get('M'))
    R0 = []
    for mm in md.M:
        r = simple_beam(mm); R0.append(r)
        c, s = mm['c'], mm['s']
        for end, off in ((mm['i'], 0), (mm['j'], 3)):
            gx = r[off]*c - r[off+1]*s; gy = r[off]*s + r[off+1]*c
            P[3*end] -= gx; P[3*end+1] -= gy          # joints receive the opposite
    B = md._B_full[md._rows]
    sol = np.linalg.solve(B, -P[md._rows])
    # unpack: reactions first, then member basic forces in column order
    k = 0; reac = {}
    for n in range(nj):
        rs = md.restraints(n); lab = md.jid[n]
        if rs == 'incl':
            a = math.radians(num(md.J[n].get('angle')))
            reac[lab + '.R'] = sol[k]; reac[lab + '.Rx'] = -math.sin(a)*sol[k]; reac[lab + '.Ry'] = math.cos(a)*sol[k]; k += 1
        else:
            for d, nm in zip(range(3), ('Rx', 'Ry', 'M')):
                if rs[d]: reac[lab + '.' + nm] = sol[k]; k += 1
    ends = []
    for mm, r in zip(md.M, R0):
        N = sol[k]; k += 1
        Mi = Mj = 0.0
        if mm['type'] == 'frame':
            if not mm['ri']: Mi = sol[k]; k += 1
            if not mm['rj']: Mj = sol[k]; k += 1
        V = (Mi + Mj)/mm['L']
        ends.append(np.array([-N, V, Mi, N, -V, Mj]) + r)
    return reac, ends

# ------------------------------------------------------------------ stiffness solve
def hermite(x, L):
    s = x/L
    N = np.array([1 - 3*s*s + 2*s**3, L*(s - 2*s*s + s**3), 3*s*s - 2*s**3, L*(-s*s + s**3)])
    dN = np.array([(-6*s + 6*s*s)/L, 1 - 4*s + 3*s*s, (6*s - 6*s*s)/L, -2*s + 3*s*s])
    return N, dN

def nodal(L, loads):
    """Consistent nodal loads in local coords (6), equal to minus the fixed-end forces."""
    f = np.zeros(6)
    for it in loads:
        k = it[0]
        if k in ('wx', 'wy'):
            _, a, b, w1, w2 = it
            if b <= a: continue
            for g, wg in zip(GP, GW):
                x = (b - a)/2*g + (a + b)/2; w = w1 + (w2 - w1)*(x - a)/(b - a); W = w*wg*(b - a)/2
                if k == 'wy':
                    N, _ = hermite(x, L); f[[1, 2, 4, 5]] += N*W
                else:
                    f[0] += (1 - x/L)*W; f[3] += x/L*W
        elif k == 'py':
            N, _ = hermite(it[1], L); f[[1, 2, 4, 5]] += N*it[2]
        elif k == 'px':
            f[0] += (1 - it[1]/L)*it[2]; f[3] += it[1]/L*it[2]
        elif k == 'm':
            _, dN = hermite(it[1], L); f[[1, 2, 4, 5]] += dN*it[2]
    return f

def klocal(mm, EA=1e3, EI=1.0):
    L = mm['L']
    a = EA/L
    if mm['type'] == 'truss':
        k = np.zeros((6, 6)); k[0, 0] = k[3, 3] = a; k[0, 3] = k[3, 0] = -a
        return k, [2, 5]
    b, c, d, e = 12*EI/L**3, 6*EI/L**2, 4*EI/L, 2*EI/L
    k = np.array([[a, 0, 0, -a, 0, 0], [0, b, c, 0, -b, c], [0, c, d, 0, -c, e],
                  [-a, 0, 0, a, 0, 0], [0, -b, -c, 0, b, -c], [0, c, e, 0, -c, d]], float)
    rel = [d_ for d_, on in ((2, mm['ri']), (5, mm['rj'])) if on]
    return k, rel

def condense(k, f, rel):
    if not rel: return k, f
    c = [i for i in range(6) if i not in rel]
    krr = k[np.ix_(rel, rel)]; kcr = k[np.ix_(c, rel)]
    km = np.zeros((6, 6)); fm = np.zeros(6)
    km[np.ix_(c, c)] = k[np.ix_(c, c)] - kcr @ np.linalg.solve(krr, kcr.T)
    fm[c] = f[c] - kcr @ np.linalg.solve(krr, f[rel])
    return km, fm

def T(mm):
    c, s = mm['c'], mm['s']
    t = np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]])
    Z = np.zeros((6, 6)); Z[:3, :3] = t; Z[3:, 3:] = t
    return Z

def solve(md):
    nj = len(md.J); nd = 3*nj
    K = np.zeros((nd, nd)); F = np.zeros(nd)
    mats = []
    for mm in md.M:
        k, rel = klocal(mm, mm.get('EA', 1e3), mm.get('EI', 1.0))
        if mm['type'] == 'truss': f = nodal(mm['L'], [l for l in mm['loads'] if l[0] in ('px', 'wx')])
        else: f = nodal(mm['L'], mm['loads'])
        d0 = mm.get('d0', 0.0)            # free elongation (temperature, fabrication): pushes the joints apart
        if d0:
            ea = mm.get('EA', 1e3)/mm['L']*d0; f[0] -= ea; f[3] += ea
        if mm['type'] == 'truss':
            kc, fc = k, f.copy()
            # transverse loads on a truss member go to its joints as simple-beam reactions
            for it in mm['loads']:
                if it[0] == 'py':
                    fc[1] += it[2]*(1 - it[1]/mm['L']); fc[4] += it[2]*it[1]/mm['L']
        else:
            kc, fc = condense(k, f, rel)
        t = T(mm); kg = t.T @ kc @ t; fg = t.T @ fc
        dofs = [3*mm['i'], 3*mm['i']+1, 3*mm['i']+2, 3*mm['j'], 3*mm['j']+1, 3*mm['j']+2]
        K[np.ix_(dofs, dofs)] += kg; F[dofs] += fg
        mats.append((k, f, rel, t, dofs))
    for n, j in enumerate(md.J):
        F[3*n] += num(j.get('FX')); F[3*n+1] += num(j.get('FY')); F[3*n+2] += num(j.get('M'))
    # joint axes: inclined rollers rotated so that local x runs along the rolling surface
    R = np.eye(nd); fixed = []
    for n in range(nj):
        rs = md.restraints(n)
        if rs == 'incl':
            a = math.radians(num(md.J[n].get('angle')))
            R[3*n:3*n+2, 3*n:3*n+2] = [[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]]
            fixed.append(3*n+1)
        else:
            fixed += [3*n+d for d in range(3) if rs[d]]
    Kr = R @ K @ R.T; Fr = R @ F
    Up = np.zeros(nd)                     # prescribed support displacements (settlements), joint axes
    for n, j in enumerate(md.J):
        if md.restraints(n) != 'incl':
            for d, key in enumerate(('dx', 'dy', 'rot')):
                if j.get(key) not in (None, ''): Up[3*n+d] = float(j[key])
    Fr = Fr - Kr @ Up
    free = [d for d in range(nd) if d not in fixed and abs(Kr[d, d]) > 1e-12]
    zero = [d for d in range(nd) if d not in fixed and abs(Kr[d, d]) <= 1e-12]
    if any(abs(Fr[d]) > 1e-9 for d in zero):
        raise RuntimeError('load on a DOF with no stiffness (mechanism)')
    Kff = Kr[np.ix_(free, free)]
    dsc = 1/np.sqrt(np.diag(Kff)); Ks = Kff*dsc[:, None]*dsc[None, :]     # diagonal scaling
    if np.linalg.matrix_rank(Ks, tol=1e-12) < len(free):
        raise RuntimeError('unstable: structure stiffness matrix is singular')
    Ur = np.zeros(nd); Ur[free] = np.linalg.solve(Kff, Fr[free])
    reac_r = Kr @ Ur - Fr                # in joint axes (Fr already holds -K Up)
    Ur = Ur + Up
    U = R.T @ Ur
    reac = {}
    for n in range(nj):
        rs = md.restraints(n); lab = md.jid[n]
        if rs == 'incl':
            reac[lab + '.R'] = reac_r[3*n+1]      # along the surface normal (local y of the joint)
            g = R[3*n:3*n+2, 3*n:3*n+2].T @ reac_r[3*n:3*n+2]
            reac[lab + '.Rx'] = g[0]; reac[lab + '.Ry'] = g[1]
        else:
            for d, nm in zip(range(3), ('Rx', 'Ry', 'M')):
                if rs[d]: reac[lab + '.' + nm] = reac_r[3*n+d]
    ends = []
    for mm, (k, f, rel, t, dofs) in zip(md.M, mats):
        u = t @ U[dofs]
        if mm['type'] == 'truss':
            q = k @ u
            q[1] = -sum(it[2]*(1 - it[1]/mm['L']) for it in mm['loads'] if it[0] == 'py')
            q[4] = -sum(it[2]*it[1]/mm['L'] for it in mm['loads'] if it[0] == 'py')
            q[0] -= f[0]; q[3] -= f[3]
        else:
            if rel:
                c = [i for i in range(6) if i not in rel]
                krr = k[np.ix_(rel, rel)]
                u = u.copy(); u[rel] = np.linalg.solve(krr, f[rel] - k[np.ix_(rel, c)] @ u[c])
            q = k @ u - f                # end forces acting ON the member, local, ccw moments
        ends.append(q)
    return U, reac, ends

# ------------------------------------------------------------------ internal forces
def internal(mm, q, x, side='right'):
    """N (tension +), V (sum of +y forces left of the section), M (sagging +) at x from i."""
    eps = 1e-9 if side == 'right' else -1e-9
    xs = x + eps
    N = -q[0]; V = q[1]; M = -q[2] + q[1]*x
    for it in mm['loads']:
        k = it[0]
        if k == 'px' and it[1] < xs: N -= it[2]
        elif k == 'py' and it[1] < xs: V += it[2]; M += it[2]*(x - it[1])
        elif k == 'm' and it[1] < xs: M -= it[2]
        elif k in ('wx', 'wy'):
            _, a, b, w1, w2 = it
            hi = min(b, x)
            if hi <= a: continue
            wa = w1; wh = w1 + (w2 - w1)*(hi - a)/(b - a)
            R_ = (wa + wh)/2*(hi - a)
            if k == 'wx': N -= R_
            else:
                V += R_; M += sum(w*(x - p) for w, p in triangle_parts(a, hi, wa, wh))
    return N, V, M

def triangle_parts(a, b, wa, wb):
    # rectangle + triangle decomposition returning (resultant, position) pairs
    L = b - a
    return [(wa*L, a + L/2), ((wb - wa)*L/2, a + 2*L/3)]

def extremes(mm, q):
    L = mm['L']
    pts = set(np.linspace(0, L, 4001))
    for it in mm['loads']:
        for p in it[1:3] if it[0] in ('wx', 'wy') else it[1:2]:
            if 0 <= p <= L: pts |= {p}
    pts = sorted(pts)
    best = {'Mmax': (-1e300, 0), 'Mmin': (1e300, 0), 'Vmax': (-1e300, 0), 'Vmin': (1e300, 0)}
    for x in pts:
        for sd in ('left', 'right'):
            if (x == 0 and sd == 'left') or (x == L and sd == 'right'): continue
            N, V, M = internal(mm, q, x, sd)
            if M > best['Mmax'][0]: best['Mmax'] = (M, x)
            if M < best['Mmin'][0]: best['Mmin'] = (M, x)
            if V > best['Vmax'][0]: best['Vmax'] = (V, x)
            if V < best['Vmin'][0]: best['Vmin'] = (V, x)
    # refine the moment peaks by golden-section search around the sampled point
    h = L/4000
    for key, sgn in (('Mmax', 1), ('Mmin', -1)):
        M0, x0 = best[key]
        a, b = max(0, x0 - h), min(L, x0 + h)
        for _ in range(80):
            c1 = b - (b - a)*0.618034; c2 = a + (b - a)*0.618034
            if sgn*internal(mm, q, c1)[2] > sgn*internal(mm, q, c2)[2]: b = c2
            else: a = c1
        xm = (a + b)/2; Mm = internal(mm, q, xm)[2]
        if sgn*Mm > sgn*M0: best[key] = (Mm, xm)
    return best

# ------------------------------------------------------------------ one case
def run_case(case):
    if case.get('module') in EXT:
        return EXT[case['module']](case)
    inp = case['input']
    md = Model(inp)
    vals = {}
    det = determinacy(md)
    for k in ('m', 'j', 'r', 'ec', 'degree', 'status', 'rank', 'equations', 'unknowns', 'geometric'):
        if k in det: vals['det.' + k] = det[k]
    if det['status'] != 'determinate' or case.get('module') == 'theory/determinacy':
        return vals
    U, reac, ends = solve(md)
    reac2, ends2 = solve_statics(md)
    big = max([abs(v) for v in reac.values()] + [1e-9])
    for key in reac:
        if abs(reac[key] - reac2[key]) > 1e-6*big:
            raise RuntimeError('%s: statics and stiffness differ at R.%s: %g vs %g' % (case['id'], key, reac2[key], reac[key]))
    bigq = max([abs(q).max() for q in ends] + [1e-9])
    for mm, q, q2 in zip(md.M, ends, ends2):
        if mm['type'] == 'frame' and abs(q - q2).max() > 1e-6*bigq:
            raise RuntimeError('%s: statics and stiffness differ on member %s: %s vs %s' % (case['id'], mm['id'], q2, q))
        if mm['type'] == 'truss' and abs(q[0] - q2[0]) > 1e-6*bigq:
            raise RuntimeError('%s: statics and stiffness differ on truss member %s' % (case['id'], mm['id']))
    for k, v in reac.items(): vals['R.' + k] = v
    for mm, q in zip(md.M, ends):
        mid = mm['id']
        if mm['type'] == 'truss':
            vals['N.' + mid] = -q[0]
            continue
        Ni, Vi, Mi = internal(mm, q, 0, 'right'); Nj, Vj, Mj = internal(mm, q, mm['L'], 'left')
        vals.update({'end.%s.Ni' % mid: Ni, 'end.%s.Vi' % mid: Vi, 'end.%s.Mi' % mid: Mi,
                     'end.%s.Nj' % mid: Nj, 'end.%s.Vj' % mid: Vj, 'end.%s.Mj' % mid: Mj})
        ex = extremes(mm, q)
        for key, (v, x) in ex.items():
            vals['mem.%s.%s' % (mid, key)] = v; vals['mem.%s.x%s' % (mid, key)] = x
    if md.mode == 'beam' and md.M:
        # whole-beam extremes with global x
        allx = []
        for mm, q in zip(md.M, ends):
            ex = extremes(mm, q)
            for key, (v, x) in ex.items(): allx.append((key, v, x + md.xy[mm['i'], 0]))
        for key, f in (('Mmax', max), ('Mmin', min), ('Vmax', max), ('Vmin', min)):
            c = [(v, x) for k, v, x in allx if k == key]
            v, x = f(c, key=lambda t: t[0])
            vals['beam.' + key] = v; vals['beam.x' + key] = x
        # zero-moment points (inflection points) inside the beam, global x
        zs = []
        for mm, q in zip(md.M, ends):
            xs = np.linspace(0, mm['L'], 4001)
            Ms = [internal(mm, q, x)[2] for x in xs]
            for a, b, ma, mb in zip(xs, xs[1:], Ms, Ms[1:]):
                if ma*mb < 0 and abs(ma) > 1e-6*max(map(abs, Ms)) and abs(mb) > 1e-6*max(map(abs, Ms)):
                    lo, hi = a, b
                    for _ in range(60):
                        mid_ = (lo + hi)/2
                        if internal(mm, q, lo)[2]*internal(mm, q, mid_)[2] <= 0: hi = mid_
                        else: lo = mid_
                    zs.append((lo + hi)/2 + md.xy[mm['i'], 0])
        for n, z in enumerate(sorted(zs)): vals['beam.x0.%d' % (n + 1)] = z
    for k, sec in enumerate(inp.get('sections', [])):
        if 'cut' in sec:
            continue                     # truss section: the cut members' forces are in N.*
        if 'member' in sec:
            mm = md.M[md.mid[str(sec['member'])]]; q = ends[md.mid[str(sec['member'])]]; x = num(sec['a'])
        else:
            X = num(sec['x'])
            for n_, mm in enumerate(md.M):
                x0, x1 = md.xy[mm['i'], 0], md.xy[mm['j'], 0]
                if x0 - 1e-9 <= X <= x1 + 1e-9: q = ends[n_]; x = X - x0; break
        N, V, M = internal(mm, q, x, sec.get('side', 'right'))
        lab = sec.get('label', str(k + 1))
        vals['sec.%s.N' % lab] = N; vals['sec.%s.V' % lab] = V; vals['sec.%s.M' % lab] = M
    return vals

# =================================================================== phases T2 to T5
# Deflections, influence lines and moving loads, approximate analysis, indeterminate structures,
# cables and arches. Elastic solves use the same stiffness routine with real E, I, A.
import copy

def props(md, inp):
    """EI and EA per member (member values override the structure's). A blank E, I or A counts as 1, so the
    answer is a coefficient: blank E and I give results as multiples of 1/EI (typing 1 does the same).
    Frame and beam members: axial deformation is neglected (EA very large) unless inp['axial'] is true;
    truss members always deform axially (EA = E A)."""
    E0, I0, A0 = inp.get('E'), inp.get('I'), inp.get('A')
    raw = inp.get('members') or []
    byid = {str(m.get('id') or (str(m['i']) + str(m['j']))): m for m in raw}
    one = lambda v: 1.0 if v in (None, '') else float(v)
    eis = []
    for mm in md.M:
        src = byid.get(mm['id'], {})
        E = one(src.get('E', E0)); I = one(src.get('I', I0)); A = one(src.get('A', A0))
        mm['EI'] = E*I; mm['_EA'] = E*A
        eis.append(mm['EI'])
    big = max(eis + [1.0])
    for mm in md.M:
        if mm['type'] == 'truss' or inp.get('axial'):
            mm['EA'] = mm['_EA']
        else:
            mm['EA'] = big*(1e3 if md.mode == 'beam' else 1e6)
    return md

def beam_with_points(inp, xs):
    """Beam mode: add free joints at the x positions in xs (no hinge), keep member properties
    of the span that contains each new joint. Returns a new input."""
    inp = copy.deepcopy(inp)
    J = inp['joints']; have = {round(float(j['x']), 9) for j in J}
    spans = inp.get('members')
    if spans:
        idx = {str(j['id']): float(j['x']) for j in J}
        spans = [dict(s, _x0=min(idx[str(s['i'])], idx[str(s['j'])]), _x1=max(idx[str(s['i'])], idx[str(s['j'])])) for s in spans]
    n = 0
    for x in xs:
        if round(x, 9) in have: continue
        have.add(round(x, 9)); n += 1
        J.append({'id': '_p%d' % n, 'x': x, 'support': 'free'})
    J.sort(key=lambda j: float(j['x']))
    mems = []
    for a, b in zip(J, J[1:]):
        m = {'i': a['id'], 'j': b['id'], 'id': str(a['id']) + str(b['id'])}
        if spans:
            xm = (float(a['x']) + float(b['x']))/2
            for s in spans:
                if s['_x0'] - 1e-9 <= xm <= s['_x1'] + 1e-9:
                    m.update({k: v for k, v in s.items() if k in ('E', 'I', 'A')}); break
        mems.append(m)
    inp['members'] = mems
    return inp

def joint_disp(md, U, lab):
    n = md.idx[lab]
    return U[3*n], U[3*n+1], U[3*n+2]

# ------------------------------------------------------------------ module 5: deflections
def run_deflection(case):
    inp = case['input']; vals = {}
    if inp.get('mode') == 'beam':
        pts = [p for p in inp.get('points', []) if 'x' in p]
        xs = [float(p['x']) for p in pts]
        xmin = min(float(j['x']) for j in inp['joints']); xmax = max(float(j['x']) for j in inp['joints'])
        grid = list(np.linspace(xmin, xmax, 601)) if inp.get('max') else []
        work = beam_with_points(inp, xs + grid)
    else:
        work = copy.deepcopy(inp)
    md = Model(work); props(md, work)
    alpha = num(inp.get('alpha'))
    raw = {str(m.get('id') or (str(m['i']) + str(m['j']))): m for m in inp.get('members') or []}
    for mm in md.M:
        src = raw.get(mm['id'], {})
        mm['d0'] = num(src.get('dL')) + alpha*num(src.get('dT'))*mm['L']
    U, reac, ends = solve(md)
    for p in inp.get('points', []):
        lab = p['label']
        if 'x' in p:
            n = int(np.argmin(abs(md.xy[:, 0] - float(p['x']))))
            lab_j = md.jid[n]
        else:
            lab_j = str(p['joint'])
        dx, dy, rz = joint_disp(md, U, lab_j)
        if md.mode != 'beam': vals['d.%s.dx' % lab] = dx
        vals['d.%s.dy' % lab] = dy
        if md.mode != 'truss': vals['d.%s.rot' % lab] = rz
    if inp.get('max'):
        ys = [(U[3*n+1], md.xy[n, 0]) for n in range(len(md.J))]
        v, x = max(ys, key=lambda t: abs(t[0]))
        # refine: parabola through the three nodes around the peak (deflection is smooth there)
        order = sorted(range(len(md.J)), key=lambda n: md.xy[n, 0])
        k = max(range(len(order)), key=lambda t: abs(U[3*order[t]+1]))
        if 0 < k < len(order) - 1:
            xs3 = [md.xy[order[t], 0] for t in (k-1, k, k+1)]; ys3 = [U[3*order[t]+1] for t in (k-1, k, k+1)]
            c2, c1, c0 = np.polyfit(xs3, ys3, 2)
            if c2 != 0:
                x = -c1/(2*c2); v = c0 + c1*x + c2*x*x
        vals['d.max.dy'] = v; vals['d.max.x'] = x
    for k, v in reac.items(): vals['R.' + k] = v
    if md.mode == 'truss':
        for mm, q in zip(md.M, ends): vals['N.' + mm['id']] = -q[0]
    return vals

# ------------------------------------------------------------------ module 8: indeterminate structures
def fem(mm, U=None, md=None):
    """Fixed-end moments, counterclockwise on the member (Kassimali), from loads and support movements."""
    k, _ = klocal(mm, mm['EA'], mm['EI']); f = nodal(mm['L'], mm['loads'])
    u = np.zeros(6)
    if md is not None:
        for e, n in ((0, mm['i']), (3, mm['j'])):
            j = md.J[n]
            u[e:e+3] = [num(j.get('dx')), num(j.get('dy')), num(j.get('rot'))]
        u = T(mm) @ u
    q = k @ u - f
    return q[2], q[5]

def run_indeterminate(case):
    inp = case['input']; md = Model(inp); props(md, inp)
    det = determinacy(md); vals = {'det.degree': det.get('degree'), 'det.status': det['status']}
    alpha = num(inp.get('alpha'))
    raw = {str(m.get('id') or (str(m['i']) + str(m['j']))): m for m in inp.get('members') or []}
    for mm in md.M:
        src = raw.get(mm['id'], {})
        mm['d0'] = num(src.get('dL')) + alpha*num(src.get('dT'))*mm['L']
    U, reac, ends = solve(md)
    for k, v in reac.items(): vals['R.' + k] = v
    for mm, q in zip(md.M, ends):
        a, b = md.jid[mm['i']], md.jid[mm['j']]
        if mm['type'] == 'truss':
            vals['N.' + mm['id']] = -q[0]; continue
        vals['Mend.' + a + b] = q[2]; vals['Mend.' + b + a] = q[5]
        fa, fb = fem(mm, md=md)
        vals['FEM.' + a + b] = fa; vals['FEM.' + b + a] = fb
        Ni, Vi, Mi = internal(mm, q, 0, 'right'); Nj, Vj, Mj = internal(mm, q, mm['L'], 'left')
        vals.update({'end.%s.Ni' % mm['id']: Ni, 'end.%s.Vi' % mm['id']: Vi, 'end.%s.Mi' % mm['id']: Mi,
                     'end.%s.Nj' % mm['id']: Nj, 'end.%s.Vj' % mm['id']: Vj, 'end.%s.Mj' % mm['id']: Mj})
        ex = extremes(mm, q)
        for key in ('Mmax', 'Mmin'):
            vals['mem.%s.%s' % (mm['id'], key)] = ex[key][0]
    # distribution factors (relative stiffness 4EI/L at every frame member end that is rigidly connected)
    for n, lab in enumerate(md.jid):
        rs = md.restraints(n)
        if rs != 'incl' and rs[2]: continue
        ends_ = [(mm, 'i') for mm in md.M if mm['i'] == n and mm['type'] == 'frame' and not mm['ri']] + \
                [(mm, 'j') for mm in md.M if mm['j'] == n and mm['type'] == 'frame' and not mm['rj']]
        if len(ends_) < 2: continue
        K = [4*mm['EI']/mm['L'] for mm, e in ends_]
        for (mm, e), kk in zip(ends_, K):
            far = md.jid[mm['j'] if e == 'i' else mm['i']]
            vals['DF.' + lab + far] = kk/sum(K)
    if md.mode == 'beam':
        for mm, q in zip(md.M, ends):
            for n, e in ((mm['i'], 0), (mm['j'], 1)):
                if md.restraints(n) != 'incl' and any(md.restraints(n)):
                    vals['Msup.' + md.jid[n]] = internal(mm, q, 0, 'right')[2] if e == 0 else internal(mm, q, mm['L'], 'left')[2]
    return vals

# ------------------------------------------------------------------ module 6: influence lines and moving loads
def unit_response(inp, fns, xload):
    """Responses to a unit downward load at deck position xload (beam: global x; floor system: on
    stringers between panel points; truss: on the loaded chord between panel joints)."""
    work = copy.deepcopy(inp); mode = work.get('mode', 'beam')
    if mode == 'beam' and not work.get('floor'):
        work['loads'] = [{'type': 'point', 'x': xload, 'P': 1}]
    else:
        # deck: panel points; unit load split by simple stringers between the two neighbouring panel points
        if mode == 'beam':
            panels = sorted(float(x) for x in work['floor'])
        else:
            yd = work.get('deckY', 0.0)
            panels = sorted(float(j['x']) for j in work['joints'] if abs(num(j.get('y')) - yd) < 1e-9)
        if xload <= panels[0]: shares = [(panels[0], 1.0)]
        elif xload >= panels[-1]: shares = [(panels[-1], 1.0)]
        else:
            k = max(i for i, p in enumerate(panels) if p <= xload)
            if k == len(panels) - 1: shares = [(panels[k], 1.0)]
            else:
                a, b = panels[k], panels[k+1]; t = (xload - a)/(b - a)
                shares = [(a, 1 - t), (b, t)]
        if mode == 'beam':
            work['loads'] = [{'type': 'point', 'x': x, 'P': s} for x, s in shares if s]
        else:
            yd = work.get('deckY', 0.0)
            for j in work['joints']: j['FX'] = 0; j['FY'] = 0
            for x, s in shares:
                for j in work['joints']:
                    if abs(float(j['x']) - x) < 1e-9 and abs(num(j.get('y')) - yd) < 1e-9: j['FY'] = -s
            work['loads'] = []
    md = Model(work); determinacy(md)
    reac, ends = solve_statics(md)
    out = {}
    for f in fns:
        t = f['kind']; lab = f['label']
        if t in ('Ry', 'Rx', 'Mr'):
            out[lab] = reac.get('%s.%s' % (f['joint'], {'Mr': 'M'}.get(t, t)), 0.0)
        elif t == 'N':
            out[lab] = -ends[md.mid[f['member']]][0]
        else:   # V or M at beam x
            X = float(f['x']); side = f.get('side', 'right')
            for n_, mm in enumerate(md.M):
                x0, x1 = md.xy[mm['i'], 0], md.xy[mm['j'], 0]
                if (x0 - 1e-9 <= X < x1 - 1e-9) or (side == 'left' and abs(X - x1) < 1e-9) or (abs(X - x1) < 1e-9 and n_ == len(md.M) - 1):
                    if side == 'left' and abs(X - x0) < 1e-9 and n_ > 0: continue
                    N, V, M = internal(mm, ends[n_], X - x0, side); break
            out[lab] = V if t == 'V' else M
    return out

def run_influence(case):
    inp = case['input']; fns = inp['functions']; vals = {}
    xs_all = [float(j['x']) for j in inp['joints']]
    x0, x1 = min(xs_all), max(xs_all)
    for p in inp.get('points', []):
        X = float(p['x']); side = p.get('side')
        eps = {'left': -1e-7, 'right': 1e-7}.get(side, 0.0)
        r = unit_response(inp, fns, min(max(X + eps, x0), x1))
        for f in fns: vals['il.%s.%s' % (f['label'], p['label'])] = r[f['label']]
    mv = inp.get('moving')
    if mv:
        # influence line sampled finely (exact at kinks: they are added) and responses by superposition
        kinks = set(xs_all) | set(float(x) for x in inp.get('floor', []) or [])
        for f in fns:
            if 'x' in f: kinks.add(float(f['x']))
        grid = sorted(set(np.round(np.linspace(x0, x1, 2001), 9)) | kinks |
                      {min(max(k + d, x0), x1) for k in kinks for d in (-1e-7, 1e-7)})
        lines = {f['label']: [] for f in fns}
        for X in grid:
            r = unit_response(inp, fns, X)
            for f in fns: lines[f['label']].append(r[f['label']])
        def at(lab, X, side=0):
            if X < x0 - 1e-12 or X > x1 + 1e-12: return 0.0
            if side: return unit_response(inp, fns, min(max(X + side*1e-7, x0), x1))[lab]
            return float(np.interp(X, grid, lines[lab]))
        for f in fns:
            lab = f['label']; y = np.array(lines[lab]); g = np.array(grid)
            pos = np.trapezoid(np.clip(y, 0, None), g); neg = np.trapezoid(np.clip(y, None, 0), g)
            net = np.trapezoid(y, g)
            best = {'max': 0.0, 'min': 0.0}
            P = num(mv.get('P')); w = num(mv.get('w')); wd = num(mv.get('wDead')); Pd = 0.0
            ymax, ymin = y.max(), y.min()
            # concentrated live load at the largest ordinate; a jump is approached from both sides
            for kx in kinks:
                for sd in (-1, 1):
                    v = at(lab, kx, sd); ymax = max(ymax, v); ymin = min(ymin, v)
            best['max'] = P*max(ymax, 0) + w*pos + wd*net
            best['min'] = P*min(ymin, 0) + w*neg + wd*net
            if mv.get('axles'):
                ax = mv['axles']; offs = np.cumsum([0] + [float(a['d']) for a in ax[1:]])
                Ps = [float(a['P']) for a in ax]
                cand = set()
                for kx in kinks:
                    for o in offs: cand.add(kx - o)
                vmax, vmin = -1e300, 1e300
                for s in cand:
                    for sd in (-1, 1):
                        v = sum(p_*at(lab, s + o, sd) for p_, o in zip(Ps, offs))
                        vmax = max(vmax, v); vmin = min(vmin, v)
                best['max'] = vmax + wd*net; best['min'] = vmin + wd*net
            vals['mv.%s.max' % lab] = best['max']; vals['mv.%s.min' % lab] = best['min']
    ab = inp.get('absolute')
    if ab:
        # simple beam, axle series: absolute maximum moment by brute force over load position
        L = x1 - x0; ax = ab['axles']
        offs = np.cumsum([0] + [float(a['d']) for a in ax[1:]]); Ps = [float(a['P']) for a in ax]
        best = (0, 0, 0)
        for s in np.linspace(-offs[-1], L, 20001):
            on = [(p_, s + o) for p_, o in zip(Ps, offs) if 0 <= s + o <= L]
            if not on: continue
            Ra = sum(p_*(L - x) for p_, x in on)/L
            for p_, x in on:
                Mx = Ra*x - sum(q*(x - xq) for q, xq in on if xq < x)
                if Mx > best[0]: best = (Mx, x, s)
        # refine around the best position
        s0 = best[2]
        for s in np.linspace(s0 - L/20000, s0 + L/20000, 2001):
            on = [(p_, s + o) for p_, o in zip(Ps, offs) if 0 <= s + o <= L]
            Ra = sum(p_*(L - x) for p_, x in on)/L
            for p_, x in on:
                Mx = Ra*x - sum(q*(x - xq) for q, xq in on if xq < x)
                if Mx > best[0]: best = (Mx, x, s)
        vals['abs.Mmax'] = best[0]; vals['abs.xM'] = best[1] + x0
        vmax = 0
        for s in np.linspace(-offs[-1], L, 20001):
            on = [(p_, s + o) for p_, o in zip(Ps, offs) if 0 <= s + o <= L]
            Ra = sum(p_*(L - x) for p_, x in on)/L; vmax = max(vmax, Ra, sum(p_ for p_, _ in on) - Ra)
        vals['abs.Vmax'] = vmax
    return vals

# ------------------------------------------------------------------ module 7: approximate analysis
def with_midhinges(inp):
    """Frame with an internal hinge at the midpoint of every member (portal and cantilever methods)."""
    w = copy.deepcopy(inp); J = w['joints']; xy = {str(j['id']): (float(j['x']), float(j['y'])) for j in J}
    mems = []; parent = {}
    for m in inp['members']:
        mid = str(m.get('id') or (str(m['i']) + str(m['j'])))
        (xa, ya), (xb, yb) = xy[str(m['i'])], xy[str(m['j'])]
        h = '_h' + mid
        J.append({'id': h, 'x': (xa + xb)/2, 'y': (ya + yb)/2, 'support': 'free', 'hinge': True})
        mems += [{'id': mid + '_1', 'i': m['i'], 'j': h}, {'id': mid + '_2', 'i': h, 'j': m['j']}]
        parent[mid] = (mid + '_1', mid + '_2')
    w['members'] = mems; w['loads'] = []
    return w, parent

def run_approximate(case):
    inp = case['input']; meth = inp['method']; vals = {}
    if meth == 'vertical':
        md0 = Model(inp)
        for g in inp['girders']:
            mm = md0.M[md0.mid[g]]; L = mm['L']
            b = {'mode': 'beam', 'joints': [{'id': 'L', 'x': 0, 'support': 'fixed'}, {'id': 'h1', 'x': 0.1*L, 'hinge': True},
                                            {'id': 'h2', 'x': 0.9*L, 'hinge': True}, {'id': 'R', 'x': L, 'support': 'fixed'}], 'loads': []}
            for it in mm['loads']:
                if it[0] == 'wy': b['loads'].append({'type': 'dist', 'x1': it[1], 'x2': it[2], 'w1': -it[3], 'w2': -it[4]})
                elif it[0] == 'py': b['loads'].append({'type': 'point', 'x': it[1], 'P': -it[2]})
            md = Model(b); U, reac, ends = solve(md)
            qs = list(zip(md.M, ends))
            Ni, Vi, Mi = internal(qs[0][0], qs[0][1], 0, 'right'); Nj, Vj, Mj = internal(qs[-1][0], qs[-1][1], qs[-1][0]['L'], 'left')
            vals.update({'end.%s.Vi' % g: Vi, 'end.%s.Mi' % g: Mi, 'end.%s.Vj' % g: Vj, 'end.%s.Mj' % g: Mj,
                         'mem.%s.Mmax' % g: max(extremes(m_, q_)['Mmax'][0] for m_, q_ in qs)})
        return vals
    w, parent = with_midhinges(inp); md = Model(w); determinacy(md)
    B = md._B_full[md._rows]; nj = len(md.J)
    P = np.zeros(3*nj)
    for n, j in enumerate(md.J):
        P[3*n] += num(j.get('FX')); P[3*n+1] += num(j.get('FY')); P[3*n+2] += num(j.get('M'))
    P = P[md._rows]
    # column index of each member's basic forces
    k = sum(1 if md.restraints(n) == 'incl' else sum(md.restraints(n)) for n in range(nj))
    colN, colM = {}, {}
    for mm in md.M:
        colN[mm['id']] = k; k += 1
        if not mm['ri']: colM[mm['id']] = ('i', k); k += 1
        if not mm['rj']: colM[mm['id']] = ('j', k); k += 1
    nu = k
    # columns: members whose ends have different y; stories by (bottom y, top y)
    xy = {str(j['id']): (float(j['x']), float(j['y'])) for j in inp['joints']}
    cols = [m for m in inp['members'] if abs(xy[str(m['i'])][0] - xy[str(m['j'])][0]) < 1e-9]
    stories = {}
    for m in cols:
        ya, yb = sorted([xy[str(m['i'])][1], xy[str(m['j'])][1]])
        stories.setdefault((ya, yb), []).append(m)
    rows = []
    for key, cs in stories.items():
        cs.sort(key=lambda m: xy[str(m['i'])][0])
        def shear(m):     # shear of the lower half, (Mi + Mj)/L of that half: only the base end has a moment
            sub = md.M[md.mid[str(m.get('id') or (str(m['i']) + str(m['j']))) + '_1']]
            r = np.zeros(nu); e, c = colM[sub['id']]; r[c] = 1/sub['L']; return r
        def axial(m):
            sub = str(m.get('id') or (str(m['i']) + str(m['j']))) + '_1'
            r = np.zeros(nu); r[colN[sub]] = 1; return r
        if meth == 'portal':
            ratio = [1 if n in (0, len(cs) - 1) else 2 for n in range(len(cs))]
            for n in range(1, len(cs)): rows.append(shear(cs[n]) - ratio[n]*shear(cs[0]))
        else:
            A = [num(m.get('A'), 1.0) for m in cs]; X = [xy[str(m['i'])][0] for m in cs]
            xc = sum(a*x for a, x in zip(A, X))/sum(A)
            # N_k/(A_k (x_k - xc)) equal for all columns of the story
            for n in range(1, len(cs)):
                rows.append(axial(cs[n])*A[0]*(X[0] - xc) - axial(cs[0])*A[n]*(X[n] - xc))
    Bx = np.vstack([B] + rows); Px = np.concatenate([-P, np.zeros(len(rows))])
    sol, res, rank, sv = np.linalg.lstsq(Bx, Px, rcond=None)
    if abs(Bx @ sol - Px).max() > 1e-8*max(1, abs(Px).max()):
        raise RuntimeError('%s: approximate method equations are inconsistent' % case['id'])
    # unpack reactions and sub-member end forces, report per original member
    k = 0; reac = {}
    for n in range(nj):
        rs = md.restraints(n); lab = md.jid[n]
        for d, nm in zip(range(3), ('Rx', 'Ry', 'M')):
            if rs[d]: reac[lab + '.' + nm] = sol[k]; k += 1
    ends = {}
    for mm in md.M:
        N = sol[colN[mm['id']]]; Mi = Mj = 0.0
        if mm['id'] in colM:
            e, c = colM[mm['id']]
            if e == 'i': Mi = sol[c]
            else: Mj = sol[c]
        V = (Mi + Mj)/mm['L']
        ends[mm['id']] = (mm, np.array([-N, V, Mi, N, -V, Mj]))
    for k_, v in reac.items(): vals['R.' + k_] = v
    for mid, (a, b) in parent.items():
        ma, qa = ends[a]; mb, qb = ends[b]
        Ni, Vi, Mi = internal(ma, qa, 0, 'right'); Nj, Vj, Mj = internal(mb, qb, mb['L'], 'left')
        vals.update({'end.%s.Ni' % mid: Ni, 'end.%s.Vi' % mid: Vi, 'end.%s.Mi' % mid: Mi,
                     'end.%s.Nj' % mid: Nj, 'end.%s.Vj' % mid: Vj, 'end.%s.Mj' % mid: Mj})
    return vals

# ------------------------------------------------------------------ module 4: cables and arches
def run_cable(case):
    inp = case['input']; vals = {}; mode = inp['mode']
    if mode == 'cable-points':
        (xa, ya), (xb, yb) = inp['A'], inp['B']; L = xb - xa
        pts = sorted(inp['points'], key=lambda p: p['x'])
        def Ms(x):                        # simple-beam moment of the loads at x (sagging +)
            Ra = sum(p['P']*(xb - p['x']) for p in pts)/L
            return Ra*(x - xa) - sum(p['P']*(x - p['x']) for p in pts if p['x'] < x)
        known = [p for p in pts if p.get('y') is not None][0]
        chord = lambda x: ya + (yb - ya)*(x - xa)/L
        H = Ms(known['x'])/(chord(known['x']) - known['y'])
        xsq = [xa] + [p['x'] for p in pts] + [xb]; ysq = [ya] + [chord(p['x']) - Ms(p['x'])/H for p in pts] + [yb]
        labs = [inp.get('labelA', 'A')] + [p['label'] for p in pts] + [inp.get('labelB', 'B')]
        vals['cab.H'] = H
        for p, y in zip(pts, ysq[1:-1]): vals['cab.y.' + p['label']] = y
        Ts = []
        for n in range(len(xsq) - 1):
            T_ = H*math.hypot(xsq[n+1] - xsq[n], ysq[n+1] - ysq[n])/(xsq[n+1] - xsq[n]); Ts.append(T_)
            vals['cab.T.' + labs[n] + labs[n+1]] = T_
        vals['cab.Tmax'] = max(Ts)
    elif mode == 'cable-uniform':
        (xa, ya), (xb, yb) = inp['A'], inp['B']; w = inp['w']; L = xb - xa; y0 = inp['ylow']
        # parabola y = y0 + w (x - x0)^2 / (2H); both supports on it
        hA, hB = ya - y0, yb - y0
        r = math.sqrt(hA/hB)                  # (x0 - xa)/(xb - x0)
        x0 = (xa + r*xb)/(1 + r)
        H = w*(x0 - xa)**2/(2*hA)
        vals['cab.H'] = H; vals['cab.x0'] = x0
        sA = w*(x0 - xa)/H; sB = w*(xb - x0)/H
        vals['cab.T.A'] = H*math.sqrt(1 + sA*sA); vals['cab.T.B'] = H*math.sqrt(1 + sB*sB); vals['cab.T.low'] = H
        vals['cab.Tmax'] = max(vals['cab.T.A'], vals['cab.T.B'])
    else:   # three-hinged arch, supports A (x=0) and C (x=L) at the same level, crown hinge at xh
        L = inp['L']; f = inp['rise']; xh = inp.get('xh', L/2); shape = inp.get('shape', 'parabolic')
        yv = (lambda x: 4*f*x*(L - x)/L**2) if shape == 'parabolic' else None
        dy = lambda x: 4*f*(L - 2*x)/L**2
        loads = []                            # (x, P down)
        for ld in inp['loads']:
            if ld['type'] == 'point': loads.append((ld['x'], ld['P']))
            else:
                a, b = ld.get('x1', 0), ld.get('x2', L); n = 2000; h = (b - a)/n
                loads += [(a + (k + 0.5)*h, ld['w']*h) for k in range(n)]
        Cy = sum(P*x for x, P in loads)/L; Ay = sum(P for _, P in loads) - Cy
        # moment about the crown of the left part: Ay xh - H f - sum P (xh - x) = 0
        H = (Ay*xh - sum(P*(xh - x) for x, P in loads if x < xh))/yv(xh)
        vals.update({'R.A.Rx': H, 'R.A.Ry': Ay, 'R.C.Rx': -H, 'R.C.Ry': Cy})
        for s in inp.get('sections', []):
            x = s['x']; y = yv(x); th = math.atan(dy(x))
            Vv = Ay - sum(P for xx, P in loads if xx < x)          # vertical shear of the left part (+ up)
            M = Ay*x - H*y - sum(P*(x - xx) for xx, P in loads if xx < x)
            # force of the left part on the section: (H, Vv); N tension +, V along the outward normal
            N = -(H*math.cos(th) + Vv*math.sin(th)); V = -H*math.sin(th) + Vv*math.cos(th)
            vals['sec.%s.N' % s['label']] = N; vals['sec.%s.V' % s['label']] = V; vals['sec.%s.M' % s['label']] = M
    return vals

EXT = {'theory/deflection': run_deflection, 'theory/indeterminate': run_indeterminate,
       'theory/influence': run_influence, 'theory/approximate': run_approximate, 'theory/cables-arches': run_cable}

def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    d = args[0] if args else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cases')   # tools/theory/cases in the repository
    out = {}; total = bad = 0
    for path in sorted(glob.glob(os.path.join(d, '*.json'))):
        case = json.load(open(path))
        vals = run_case(case)
        out[case['id']] = vals
        print('== %s  %s' % (case['id'], case['name']))
        tol = case.get('bookTol', 0.005)
        for k, exp in case.get('expect', {}).items():
            got = vals.get(k)
            total += 1
            if isinstance(exp, (str, bool)) or exp is None:
                ok = got == exp
            elif case.get('bookAbs') and got is not None and not isinstance(got, (str, bool)):
                ok = abs(abs(got) - abs(exp)) <= tol*max(abs(exp), case.get('zeroFloor', 1e-6)) + 1e-9
            elif got is None or isinstance(got, (str, bool)):
                ok = False
            else:
                ok = abs(got - exp) <= tol*max(abs(exp), case.get('zeroFloor', 1e-6)) + 1e-9 or (abs(exp) < 1e-9 and abs(got) < 1e-6)
            if not ok: bad += 1
            g = ('%.6g' % got) if isinstance(got, float) else str(got)
            print('   %-4s %-22s book %-12s ref %s' % ('ok' if ok else 'DIFF', k, exp, g))
    print('\n%d of %d book values reproduced (%d differ).' % (total - bad, total, bad))
    if '--json' in sys.argv:
        p = sys.argv[sys.argv.index('--json') + 1]
        json.dump(out, open(p, 'w'), indent=1, default=lambda o: float(o) if isinstance(o, np.floating) else bool(o))

if __name__ == '__main__':
    main()
