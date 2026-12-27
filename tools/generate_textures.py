#!/usr/bin/env python3
"""
Proceduralny generator tekstur materiałów (textures-src/) dla galerii.

Każda tekstura jest bezszwowa (szum liczony przez FFT jest z natury okresowy)
i ma komplet map: kolor + normal + roughness, liczonych z TEJ SAMEJ mapy
wysokości — dlatego przebarwienia, rysy i połysk zgadzają się ze sobą.

Wymaga: pip install numpy scipy opencv-python-headless Pillow
Użycie:  python tools/generate_textures.py && python generate_webp.py
"""
import os
import numpy as np
import cv2
from scipy.spatial import cKDTree

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'textures-src')


def noise(shape, beta=2.0, lo=1, hi=1e9, seed=0, ax=1.0, ay=1.0):
    """Okresowy szum widmowy 1/f^beta; ax/ay > 1 rozciąga go wzdłuż osi x/y."""
    h, w = shape
    rng = np.random.default_rng(seed)
    f = np.fft.rfft2(rng.standard_normal((h, w)).astype(np.float32))
    fy = np.fft.fftfreq(h)[:, None] * h * ay
    fx = np.fft.rfftfreq(w)[None, :] * w * ax
    r = np.hypot(fx, fy)
    r[0, 0] = 1
    a = r ** (-beta / 2) * (r >= lo) * (r <= hi)
    a[0, 0] = 0
    n = np.fft.irfft2(f * a, s=(h, w))
    return ((n - n.mean()) / (n.std() + 1e-9)).astype(np.float32)


def worley(shape, count, seed=0, k=2):
    h, w = shape
    pts = np.random.default_rng(seed).random((count, 2)) * [h, w]
    t = cKDTree(pts, boxsize=[h, w])
    yy, xx = np.mgrid[0:h, 0:w]
    d, i = t.query(np.stack([yy.ravel(), xx.ravel()], 1), k=k, workers=-1)
    return d.reshape(h, w, k).astype(np.float32), i.reshape(h, w, k)


def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = t[..., None] if t.ndim == 2 else t
    return a * (1 - t) + b * t


def rgb(*c):
    return np.array(c, np.float32)


def flat(shape, c):
    return np.ones((*shape, 1), np.float32) * rgb(*c)


def warp(img, dx, dy):
    h, w = img.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    return cv2.remap(img, (xx + dx) % w, (yy + dy) % h, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)


def save(name, color=None, height=None, strength=1.0, rough=None, q=82):
    def w(kind, im, quality):
        cv2.imwrite(os.path.join(OUT, f'{name}_{kind}.jpg'), im, [cv2.IMWRITE_JPEG_QUALITY, quality])
    if color is not None:
        w('color', np.clip(color, 0, 255).astype(np.uint8)[..., ::-1], 93)
    if height is not None:
        gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
        gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
        n = np.dstack([-gx, gy, np.ones_like(gx)])  # OpenGL (Y+), jak w three.js
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        w('normal', ((n * .5 + .5) * 255).round().astype(np.uint8)[..., ::-1], q)
    if rough is not None:
        w('roughness', (np.clip(rough, 0, 1) * 255).astype(np.uint8), 85)
    print(' ', name)


def fabric():
    """Gruby splot koszykowy, 0,5 m: melanż przędzy, wytarcia, zmechacenia."""
    s = (1024, 1024); n = 64; p = 1024 // n
    yy, xx = np.mgrid[0:1024, 0:1024].astype(np.float32)
    dx, dy = noise(s, 2, 2, 60, 1) * 1.3, noise(s, 2, 2, 60, 2) * 1.3
    X, Y = (xx + dx) % 1024, (yy + dy) % 1024
    ix, iy = (X // p).astype(int) % n, (Y // p).astype(int) % n
    u, v = X % p / p - .5, Y % p / p - .5
    over = (ix + iy) % 2 == 0
    warpH = np.sqrt(np.clip(1 - (2 * u) ** 2, 0, 1)) * (.55 + .45 * np.cos(np.pi * v))
    weftH = np.sqrt(np.clip(1 - (2 * v) ** 2, 0, 1)) * (.55 + .45 * np.cos(np.pi * u))
    h = np.where(over, warpH, weftH)
    twist = np.where(over, np.sin((v * 3 + u * 1.2) * 2 * np.pi), np.sin((u * 3 + v * 1.2) * 2 * np.pi))
    h = h + .10 * twist + .05 * noise(s, 0, 100, 512, 3)
    r = np.random.default_rng(4)
    yarn = np.where(over, r.normal(0, 1, n)[ix], r.normal(0, 1, n)[iy])
    cell = r.normal(0, 1, (n, n))[iy, ix]
    tone = .80 + .20 * h + .045 * yarn + .05 * cell + .045 * noise(s, 2.2, 1, 12, 5) + .03 * twist
    c = flat(s, (94, 112, 124)) * tone[..., None]
    c = mix(c, flat(s, (150, 160, 162)) * tone[..., None], np.clip(cell - 1.1, 0, 1) * .24)      # jasne włókna
    c = mix(c, flat(s, (116, 116, 108)) * tone[..., None], sm(.6, 2.2, noise(s, 2.0, 3, 24, 6)) * .16)  # spłowienia
    save('fabric', c, h, 2.4, .86 + .06 * noise(s, 2, 1, 20, 8) - .08 * h)


def wood():
    """Jasny, neutralny fornir (słoje wzdłuż U) — kolor nadaje materiał."""
    s = (512, 1024)
    yy = np.mgrid[0:512, 0:1024][0].astype(np.float32) / 512
    bend = noise(s, 2.6, 1, 9, 1, 3.0, 1.0) * .050 + noise(s, 2, 2, 30, 2, 7, 1) * .006
    ring = (yy + bend) * 13
    f = ring % 1
    growth = np.where(f < .82, (f / .82) ** 2.2, (1 - f) / .18)
    fibre = noise(s, .6, 8, 512, 3, 26, 1)
    pores = sm(1.5, 2.6, noise(s, .3, 40, 512, 4, 18, 1))
    streak = noise(s, 1.6, 1, 60, 5, 14, 1)
    tone = 1.0 - .20 * growth + .045 * fibre + .075 * streak - .30 * pores
    c = flat(s, (214, 190, 162)) * tone[..., None]
    c = mix(c, c * rgb(1.08, .92, .78), sm(-.5, 2, noise(s, 2.2, 1, 9, 6, 3, 1)) * .6)     # cieplejsze pasma
    c = mix(c, c * rgb(.62, .58, .55), sm(1.5, 2.8, noise(s, 2.6, 1, 10, 7)) * .55)        # ciemne przebarwienia
    kn = np.zeros(s, np.float32)
    for (kx, ky, kr) in ((790, 370, 9),):                                 # sęki
        x = np.mgrid[0:512, 0:1024][1]
        kn = np.maximum(kn, np.exp(-(((x - kx) / 2.2) ** 2 + (yy * 512 - ky) ** 2) / (2 * kr ** 2)))
    c = mix(c, flat(s, (92, 62, 42)), sm(.45, 1., kn) * .55)
    h = .5 - .22 * growth - 1.0 * pores + .10 * fibre
    save('wood', c, h, .9, .44 + .12 * growth + .22 * pores + .06 * noise(s, 2.2, 1, 12, 8) + .10 * sm(1.3, 2.5, noise(s, 2.4, 1, 14, 9)))


def cracks(s, count, seed, width):
    d, _ = worley(s, count, seed)
    e = d[..., 1] - d[..., 0]
    e = warp(e, noise(s, 2.2, 2, 80, seed + 1) * 26, noise(s, 2.2, 2, 80, seed + 2) * 26)
    keep = sm(.55, 1.5, noise(s, 2.5, 1, 5, seed + 3))
    return (1 - sm(0, width, e)) * keep


def floor():
    """Zacierany beton, płyta 4x4 m: chmury, plamy, rysy włosowate, dylatacje."""
    s = (2048, 2048)
    cloud = noise(s, 2.7, 1, 30, 1); mid = noise(s, 2, 6, 200, 2); fine = noise(s, .5, 200, 1024, 3)
    swirl = warp(noise(s, 1.2, 20, 300, 4, 6, 1), noise(s, 2.4, 1, 6, 5) * 90, noise(s, 2.4, 1, 6, 6) * 90)
    tone = 1 + .055 * cloud + .035 * mid + .028 * fine + .020 * swirl
    c = flat(s, (204, 203, 196)) * tone[..., None]
    c = mix(c, c * rgb(1.0, .955, .88), sm(-.2, 2, noise(s, 2.5, 1, 12, 7)) * .8)          # ciepłe, żelaziste
    c = mix(c, c * rgb(.78, .80, .82), sm(.7, 2.3, noise(s, 2.3, 2, 24, 8)) * .45)         # wilgotne/ciemne plamy
    d, i = worley(s, 2600, 9, 1)                                                         # kruszywo
    rng = np.random.default_rng(10); rad = rng.uniform(1.0, 4.2, 2600)[i[..., 0]] if i.ndim == 3 else None
    agg = 1 - sm(.7, 1.2, d[..., 0] / rad)
    c = mix(c, flat(s, (128, 124, 118)) * rng.uniform(.7, 1.5, 2600)[i[..., 0]][..., None], agg * .5)
    d2, i2 = worley(s, 7, 21, 1)                                                          # zacieki-pierścienie
    r0 = rng.uniform(60, 150, 7)[i2[..., 0]]
    ring = warp(np.exp(-((d2[..., 0] - r0) / 5) ** 2) + .35 * (d2[..., 0] < r0), mid * 6, cloud * 9)
    c = mix(c, c * rgb(.80, .77, .72), np.clip(ring, 0, 1) * .38)
    k = cracks(s, 16, 30, 1.8)
    c = mix(c, flat(s, (92, 88, 82)), k * .72)
    yy, xx = np.mgrid[0:2048, 0:2048]
    e = np.minimum(np.minimum(xx, 2047 - xx), np.minimum(yy, 2047 - yy)).astype(np.float32)
    joint = 1 - sm(1.2, 2.8, e)                                                           # nacięcia dylatacyjne
    c = c * (1 - .10 * np.exp(-e / 26))[..., None]
    c = mix(c, flat(s, (74, 72, 70)), joint * .9)
    h = .10 * mid + .07 * fine + .08 * swirl - .8 * k - 2.2 * joint - .25 * agg
    r = .50 + .085 * cloud + .05 * mid + .05 * swirl + .30 * k + .35 * joint + .10 * np.clip(ring, 0, 1)
    save('floor', c, cv2.resize(h, (1024, 1024), interpolation=cv2.INTER_AREA), 1.3,
         cv2.resize(r, (1024, 1024), interpolation=cv2.INTER_AREA))


def wall():
    """Tynk gładzony pacą, 3x3 m: ślady pacy, łaty, delikatne odbarwienia."""
    s = (1024, 1024)
    d, i = worley(s, 120, 1, 2)
    wx, wy = noise(s, 2.2, 1, 40, 30) * 16, noise(s, 2.2, 1, 40, 31) * 16
    d, i = warp(d, wx, wy), np.stack([warp(i[..., k].astype(np.float32), np.round(wx), np.round(wy)).round().astype(int) for k in (0, 1)], 2)
    rng = np.random.default_rng(2)
    lay = np.stack([noise(s, 1.3, 6, 300, 10 + k, *a) for k, a in enumerate(((7, 1), (1, 7), (4, 2.5), (2.5, 4)))], 0)
    pick = rng.integers(0, 4, 120)
    sel = pick[i[..., 0]]
    stroke = np.take_along_axis(lay, sel[None], 0)[0]
    edge = sm(0, 34, d[..., 1] - d[..., 0])
    ridge = np.exp(-((d[..., 1] - d[..., 0]) / 5) ** 2) * sm(-.3, 1, noise(s, 2, 1, 12, 20))
    patch = cv2.GaussianBlur(rng.normal(0, 1, 120)[i[..., 0]].astype(np.float32), (0, 0), 9)
    cl = noise(s, 2.6, 1, 10, 21); fine = noise(s, .4, 150, 512, 22)
    h = .30 * stroke * edge + .45 * ridge + .35 * patch + .10 * fine
    tone = 1.03 + .020 * cl + .020 * stroke * edge + .024 * patch + .016 * fine + .030 * ridge
    c = flat(s, (184, 169, 152)) * tone[..., None]
    c = mix(c, c * rgb(.955, .93, .885), sm(.3, 2.2, noise(s, 2.5, 1, 9, 23)) * .35)
    c = mix(c, c * rgb(1.03, 1.05, 1.07), sm(.4, 2.2, noise(s, 2.5, 1, 9, 24)) * .7)
    save('wall', c, h, .75, .86 + .05 * cl - .06 * ridge + .03 * stroke)


def rug():
    """Cały dywan 8 x 7,2 m: pasy, bordiura, abrasz (różnice partii wełny), wytarcia."""
    H, W = 1843, 2048
    s = (H, W)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    e = np.minimum(np.minimum(xx, W - 1 - xx), np.minimum(yy, H - 1 - yy)) + noise(s, 1.6, 6, 200, 1) * .9
    rng = np.random.default_rng(2)
    abr = cv2.GaussianBlur(np.repeat(rng.normal(0, 1, H // 12 + 1), 12)[:H].astype(np.float32)[:, None], (1, 0), 0, sigmaY=5)
    knot = cv2.resize(rng.normal(0, 1, (H // 3, W // 3)).astype(np.float32), (W, H), interpolation=cv2.INTER_NEAREST)
    pile = noise(s, .8, 60, 900, 3); cloud = noise(s, 2.6, 1, 14, 4)
    tone = 1 + .055 * abr + .055 * knot + .045 * pile + .06 * cloud
    ochre, deep, cream, ink = (156, 116, 58), (104, 62, 34), (196, 172, 126), (58, 50, 46)
    c = flat(s, ochre)
    c = mix(c, flat(s, (134, 92, 44)), sm(-1, 1.6, noise(s, 2.2, 2, 30, 5)) * .55)
    band = lambda a, b: sm(a - 1, a + 1, e) * (1 - sm(b - 1, b + 1, e))
    c = mix(c, flat(s, deep), 1 - sm(119, 121, e))
    c = mix(c, flat(s, cream), band(112, 124)); c = mix(c, flat(s, cream), band(28, 35)); c = mix(c, flat(s, ink), band(140, 145))
    t = np.where(np.minimum(yy, H - 1 - yy) < np.minimum(xx, W - 1 - xx), xx, yy)             # romby w bordiurze
    dia = np.abs((t % 72) / 36 - 1) * 26 + np.abs(e - 74)
    inb = (e > 38) & (e < 110)
    c = mix(c, flat(s, cream), (1 - sm(25, 27, dia)) * inb); c = mix(c, flat(s, deep), (1 - sm(17, 19, dia)) * inb)
    c = mix(c, flat(s, ochre), (1 - sm(7, 9, dia)) * inb)
    c = c * tone[..., None]
    wear = sm(-.2, 1.8, 1.3 * np.exp(-(((yy - H * .62) / 210) ** 2)) + .55 * noise(s, 2.3, 1, 14, 6))    # wydeptana ścieżka
    c = mix(c, c * .72 + rgb(178, 160, 128) * .28, wear * .75)
    c = mix(c, c * rgb(.62, .56, .52), sm(1.7, 2.7, noise(s, 2.4, 2, 22, 7)) * .38)           # plamy
    save('rug', c)
    s = (512, 512); d, _ = worley(s, 2600, 8, 1)                                          # runo pętelkowe
    loops = np.sqrt(np.clip(1 - (d[..., 0] / 6.6) ** 2, 0, 1))
    save('rug', None, loops + .12 * noise(s, .6, 60, 256, 9), 1.6)


def ceramic():
    """Szkliwo reaktywne: cętki, zacieki, wapienny osad."""
    s = (512, 1024)
    base = flat(s, (72, 62, 52)) * (1 + .12 * noise(s, 2.3, 1, 20, 1) + .05 * noise(s, .5, 80, 400, 2))[..., None]
    drip = sm(.1, 1.8, noise(s, 2, 2, 60, 3, 1, 6))
    c = mix(base, flat(s, (112, 90, 66)), drip * .55)
    sp = sm(2.0, 2.9, noise(s, .8, 30, 300, 4)); c = mix(c, flat(s, (26, 22, 20)), sp * .8)
    v = np.mgrid[0:512, 0:1024][0] / 511.0
    lime = sm(1.0, 3.2, noise(s, 2.4, 2, 90, 5, 1, 2.5) + 1.5 * sm(.55, 1, v) + .5 * sm(.12, 0, v))
    c = mix(c, flat(s, (176, 168, 152)), lime * .42)
    h = .25 * noise(s, 2, 2, 60, 6) + .5 * drip + .3 * lime - .4 * sp
    save('ceramic', c, h, .8, .34 + .42 * lime + .07 * noise(s, 2, 2, 60, 7) + .1 * sp)


def soil():
    s = (512, 512)
    d, i = worley(s, 900, 1); d2, i2 = worley(s, 5000, 2)
    r = np.random.default_rng(3)
    a = np.sqrt(np.clip(1 - (d[..., 0] / 11) ** 2, 0, 1)); b = np.sqrt(np.clip(1 - (d2[..., 0] / 4.6) ** 2, 0, 1))
    h = a * r.uniform(.2, 1, 900)[i[..., 0]] + .35 * b
    c = flat(s, (62, 45, 33)) * (.35 + .9 * h + .25 * r.random(5000)[i2[..., 0]])[..., None]
    c = mix(c, flat(s, (168, 160, 148)) * (.4 + .6 * a)[..., None], (r.random(900)[i[..., 0]] > .95) * sm(.3, .5, a))    # perlit
    c = mix(c, flat(s, (74, 92, 44)) * (.5 + .5 * h)[..., None], sm(1.0, 2, noise(s, 2.2, 1, 12, 4)) * .6)                 # mech
    save('soil', c, h, 5.0)


def bark():
    s = (512, 512); v = np.mgrid[0:512, 0:512][0].astype(np.float32)
    # dracena: poprzeczne blizny po liściach
    y = v + noise(s, 2.2, 1, 12, 1) * 5; f = (y % 32) / 32
    h = f + .18 * noise(s, 1, 10, 200, 2) + .25 * noise(s, 1.2, 8, 200, 3, 1, 8)
    c = flat(s, (138, 104, 72)) * (.62 + .38 * f + .06 * noise(s, 1.5, 4, 200, 4))[..., None]
    c = mix(c, flat(s, (120, 122, 104)), sm(.7, 2, noise(s, 2.2, 1, 14, 5)) * .5)
    save('cane', c, h, 2.2, np.full(s, .85, np.float32))
    # bonsai: głębokie, podłużne spękania
    d, i = worley((128, 512), 70, 6)
    e = cv2.resize(np.tile(d[..., 1] - d[..., 0], (3, 1)), (512, 1536), interpolation=cv2.INTER_CUBIC)[512:1024]
    e = warp(e, noise(s, 2.6, 2, 40, 7) * 7, noise(s, 2.6, 2, 40, 8) * 14)
    pl = sm(0, 12, e); h = pl + .22 * noise(s, 1.4, 6, 240, 9, 1, 5)
    c = flat(s, (106, 80, 58)) * (.30 + .72 * pl + .10 * noise(s, 1.5, 4, 240, 10))[..., None]
    c = mix(c, flat(s, (128, 124, 108)), sm(.6, 1.9, noise(s, 2.2, 1, 14, 11)) * pl * .55)
    c = mix(c, flat(s, (78, 92, 48)), sm(1.0, 2.2, noise(s, 2.2, 1, 12, 12)) * .6)
    save('bark', c, h, 3.2)


def leaf():
    """Atlas 4 liści (U: w poprzek, V=0 nasada u dołu, V=1 czubek)."""
    H, w = 512, 128; out = []; hh = []
    for k in range(4):
        s = (H, w); u = (np.mgrid[0:H, 0:w][1] + .5) / w * 2 - 1; v = 1 - (np.mgrid[0:H, 0:w][0] + .5) / H
        rib = np.exp(-(u / .09) ** 2); vein = np.sin(u * 46 + noise(s, 2, 1, 8, k) * .3)
        c = mix(flat(s, (38, 84, 40)), flat(s, (74, 122, 56)), np.clip(.35 + .25 * noise(s, 2.2, 1, 12, 10 + k, 1, 5) + .3 * v, 0, 1))
        c = c * (1 + .06 * vein)[..., None]
        c = mix(c, flat(s, (134, 152, 82)), rib * .55 * (1 - .5 * v))
        n = noise(s, 2, 1, 24, 20 + k)
        c = mix(c, flat(s, (168, 156, 66)), sm(.62, 1.0, np.abs(u) * .55 + v * .52 + n * .09) * (.75 if k != 2 else 1))   # żółknące brzegi
        c = mix(c, flat(s, (122, 82, 44)), sm(.92, .98, v + .07 * np.abs(u) * v + n * .022 + (.06 if k == 1 else 0)))    # suche czubki
        c = mix(c, flat(s, (104, 78, 40)), sm(2.0, 2.7, noise(s, 1.6, 4, 40, 30 + k)) * .8)                              # plamki
        c = mix(c, flat(s, (150, 158, 110)), (1 - sm(0, .13, v)) * .7)
        out.append(c); hh.append(.35 * vein + 1.6 * rib)
    save('leaf', np.concatenate(out, 1), np.concatenate(hh, 1), .55)


def canvas():
    s = (256, 256); yy, xx = np.mgrid[0:256, 0:256]
    a = np.sin(xx * 2 * np.pi / 8); b = np.sin(yy * 2 * np.pi / 8)
    ch = ((xx // 8 + yy // 8) % 2) * 2 - 1
    save('canvas', None, .5 * (np.abs(a) * (1 + .5 * ch) + np.abs(b) * (1 - .5 * ch)) + .1 * noise(s, 1, 4, 128, 1), 1.0)


def grunge():
    """Mapa przebarwień w skali całej sali (patrz src/materials.js):
    R — łagodne chmury, G — drobniejsze plamy, B — wyraźne zacieki."""
    s = (1024, 1024)
    to = lambda n: np.clip(.5 + n * .19, 0, 1)
    st = sm(1.0, 1.7, warp(noise(s, 2.4, 2, 26, 3), noise(s, 2, 8, 120, 4) * 7, noise(s, 2, 8, 120, 5) * 7))
    edge = np.clip(st * (1 - st) * 4, 0, 1)
    im = np.dstack([to(noise(s, 2.8, 1, 12, 1)), to(noise(s, 1.9, 4, 180, 2)), np.clip(.55 * st + .45 * edge, 0, 1)])
    cv2.imwrite(os.path.join(OUT, 'grunge_color.jpg'), (im * 255).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 93])
    print('  grunge')


if __name__ == '__main__':
    for fn in (fabric, wood, floor, wall, rug, ceramic, soil, bark, leaf, canvas, grunge):
        fn()
