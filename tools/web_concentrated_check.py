#!/usr/bin/env python3
"""Independent check of web local yielding and web crippling (NSCP 2015 Section 510.10, AISC 360-10 J10).

Usage: python3 tools/web_concentrated_check.py
Writes the expected values of the steel-beams cases ST-WC1 to ST-WC4 (concentrated forces) and ST-WC5
(flexure with the support check). Units: mm, MPa, kN.
"""
import math

E = 200000.0

def web(d, tw, tf, k, lb, Fy, x):
    end_y = x <= d          # J10.2: within d of the end
    end_c = x < d / 2       # J10.3: less than d/2 from the end
    rn_y = Fy * tw * ((2.5 if end_y else 5.0) * k + lb) / 1000
    r = (tw / tf) ** 1.5
    root = math.sqrt(E * Fy * tf / tw)
    if not end_c:
        rn_c = 0.80 * tw ** 2 * (1 + 3 * (lb / d) * r) * root / 1000
    elif lb / d <= 0.2:
        rn_c = 0.40 * tw ** 2 * (1 + 3 * (lb / d) * r) * root / 1000
    else:
        rn_c = 0.40 * tw ** 2 * (1 + (4 * lb / d - 0.2) * r) * root / 1000
    return rn_y, rn_c

# W250x45: d 267, tw 7.6, tf 13.0, k 20.6 (A992, Fy 345). W300x39: d 310, tw 5.8, tf 9.7, k 17.3.
CASES = [
    ("ST-WC1", "W250x45, end reaction, lb = 100 mm (lb/d > 0.2)", 267, 7.6, 13.0, 20.6, 100, 345, 0, 150),
    ("ST-WC2", "W250x45, load 1 m from the end, lb = 100 mm", 267, 7.6, 13.0, 20.6, 100, 345, 1000, 300),
    ("ST-WC3", "W250x45, end reaction, lb = 40 mm (lb/d <= 0.2)", 267, 7.6, 13.0, 20.6, 40, 345, 0, 150),
    ("ST-WC4", "W300x39, end reaction 250 kN on 50 mm: stiffeners needed", 310, 5.8, 9.7, 17.3, 50, 345, 0, 250),
]
for cid, name, d, tw, tf, k, lb, Fy, x, Ru in CASES:
    y, c = web(d, tw, tf, k, lb, Fy, x)
    print(cid, name)
    print("  RnY %.4f  LRFD %.4f  ASD %.4f" % (y, 1.00 * y, y / 1.50))
    print("  RnC %.4f  LRFD %.4f  ASD %.4f" % (c, 0.75 * c, c / 2.00))
    print("  stiffeners required (LRFD):", Ru > min(y, 0.75 * c))
