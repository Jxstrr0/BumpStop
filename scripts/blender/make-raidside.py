"""
The second scenery kit: what makes one raid look different from the next,
and the people who come out to watch.

Run it like the first one (`pip install bpy==5.1.2`):

    python scripts/blender/make-raidside.py

It writes public/models/raidside.glb.gz. The mesh builder, the palette and
the tree and rock recipes are make-scenery.py's; this file only adds pieces.
It's a file of its own so the test track, which needs none of it, doesn't
wait for it. The rules are the same: one mesh a piece, colours painted on
the corners, standing on the ground at its origin, real size in metres.

- Anything with a front faces the road when it stands on the right with no
  turn (Blender +Y, three.js -Z).
- A piece called `Glow_<name>` is the part of `<name>` that gives off light
  (a lit window, a fire). The game stands it on the same spot and never
  dims it, so it shines on a night stage.

What's in the file:

    Burnt_A, _B, _Far           charred trunks, for the old burn
    Tamarack, _Gold, _Far(...)  larches: soft green, and gold in the fall
    Jackpine_A, _B, _Far        short, bushy pines for sandy ground
    Poplar, Poplar_Far          pale-trunked prairie bluff trees
    Birch_Gold_Far              the far gold woods
    Stunt, Stunt_Snow           knee-high to chest-high tundra spruce
    Outcrop_A, _B, _Snow        bare granite domes, metres across
    Grass_Gold_A, _B            dry straw-coloured tufts
    Shrub_Red, Shrub_Lush       dwarf birch turned red; wet green willow
    Drift, Sastrugi             wind-packed snow
    SnowBank, IceRidge          the ploughed edge of an ice road; heaved ice
    IceMarker                   a spruce bough stood in the snow to mark the road
    IceHut_A, _B, Cabin         fishing shacks, a log cabin (with lit windows)
    Fence, SnowFence            post and wire; slatted snow fence
    LogDeck, Slash              cut logs in a stack; a pile of trimmings
    GrainBin, Windpump, Barn    the dry middle of the country
    SpoilHeap, Headframe,       the mines and the gravel pit
    HaulTruck, Conveyor,
    GravelPile, Digger
    Grandstand, FairTent,       the fall fair
    FerrisWheel, Bunting, Booth
    Fan_1..6, Fan_Snow_1..4     people watching (made up, every one)
    Marshal, Marshal_Snow       a marshal in an orange vest, with a flag
    Camera                      a photographer
    Pickup, Wagon, Camper, Sled what they came in
    Tent, Canopy, Chairs,       and what they brought
    Supper, Smoker, Campfire,
    Tape, Canoe

No real brands, logos, places or people.
"""

import contextlib
import importlib.util
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location('make_scenery', os.path.join(HERE, 'make-scenery.py'))
kit = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(kit)

from mathutils import Matrix, Vector  # noqa: E402  (comes with bpy, which the kit has loaded)

C, Item, rgb, mix, shade, TAU, V = kit.C, kit.Item, kit.rgb, kit.mix, kit.shade, kit.TAU, Vector

# Colours the first kit doesn't have.
C.update({k: rgb(v) for k, v in {
    'char': '#1F1D1C', 'charGrey': '#5A5653', 'charBrown': '#4A372B',
    'ice': '#A9C8DA', 'iceDeep': '#7FA9C2', 'iceLight': '#DCEBF3',
    'log': '#A07C55', 'logEnd': '#D8BC8C',
    'barn': '#8E3B2F', 'barnDark': '#6B2A22',
    'spoil': '#8F8778', 'spoilDark': '#6E675C', 'ochre': '#A9824F', 'gravel': '#B9A67F', 'gravelDark': '#97845F',
    'plant': '#D9A32B', 'plantDark': '#A87A1C',
    'canvas': '#D8CDB2',
    'vest': '#F26A1B', 'vestBand': '#F6F0C8',
    'skinA': '#E3B795', 'skinB': '#C48E66', 'skinC': '#8A5A3C', 'skinD': '#F0CDB0',
    'denim': '#3F5470', 'khaki': '#8C7E5F', 'black': '#2B2C30', 'navy': '#2D3A55',
    'red': '#A9392F', 'mustard': '#C79A35', 'teal': '#2F6E73', 'plum': '#6A4668', 'moss2': '#5F6B3F', 'sky': '#6E97B5',
    'cream': '#E9E0CC', 'flame': '#FFB23E', 'flameHot': '#FFE79A',
}.items()})


@contextlib.contextmanager
def colours(**swap):
    """Build a piece from the first kit's recipes in other colours."""
    old = {k: C[k] for k in swap}
    C.update({k: rgb(v) for k, v in swap.items()})
    try:
        yield
    finally:
        C.update(old)


def rot_z(a):
    return Matrix.Rotation(a, 3, 'Z')


# --- Trees and ground ---------------------------------------------------------------

def burnt(name, seed, height, stubs):
    """A tree after the fire: a black spar, grey where the bark has gone, with a few burnt stubs."""
    it = Item(name, seed)
    rng = it.rng
    lean = rng.uniform(-0.05, 0.05) * height

    def bark(co, n):
        return mix(C['char'], C['charGrey'], (co.z / height) * 0.9 + 0.25 * n.x)

    it.loft([((0, 0, 0), 0.17, C['char']), ((lean * 0.4, 0, height * 0.45), 0.1, None), ((lean, 0, height), 0.025, None)], bark)
    for _ in range(stubs):
        a, z = rng.uniform(0, TAU), height * rng.uniform(0.35, 0.95)
        reach = rng.uniform(0.35, 1.0) * (1.15 - z / height)
        x = lean * z / height
        it.tube((x, 0, z), (x + reach * math.cos(a), reach * math.sin(a), z + reach * rng.uniform(-0.3, 0.2)), 0.03, C['char'],
                sides=3, r2=0.006, caps=False)
    return it


def far_leaf(name, seed, height, spread, base, tip, dark):
    """A broadleaf tree for the far hillsides, where each is a few pixels: a stick and a lumpy crown."""
    it = Item(name, seed)
    it.tube((0, 0, 0), (0, 0, height * 0.5), 0.09, C['birch'], sides=3, caps=False)
    leaf = kit.lit(base, tip, dark)
    it.blob((0, 0, height * 0.66), (spread, spread, height * 0.36), leaf, jitter=0.22)
    return it


def outcrop(name, seed, size, snow=False):
    """A dome of bare granite, scraped smooth by ice: pale streaks, dark cracks, moss (or snow) on the flats."""
    it = Item(name, seed)
    rng = it.rng
    pts = []
    for ring, (r, z) in enumerate(((1.0, 0.0), (0.94, 0.38), (0.74, 0.72), (0.42, 0.95), (0.1, 1.0))):
        n = (13, 12, 10, 7, 2)[ring]
        for k in range(n):
            a = TAU * k / n + rng.uniform(-0.2, 0.2)
            rr = r * rng.uniform(0.86, 1.08)
            pts.append((size[0] * rr * math.cos(a), size[1] * rr * math.sin(a), size[2] * z * rng.uniform(0.88, 1.06) - 0.3))

    def colour(co, n):
        c = mix(C['graniteDark'], C['granite'], 0.35 + 0.65 * max(0.0, n.z))
        c = shade(c, 0.92 + 0.16 * rng.random())
        if snow and n.z > 0.62:
            return mix(C['snow'], C['snowShade'], rng.random() * 0.5)
        if n.z > 0.86:
            return mix(c, C['lichen'], 0.5)
        return mix(c, C['graniteLight'], 0.45) if rng.random() < 0.3 else c

    it.hull(pts, colour)
    return it


def snow_lump(name, seed, length, width, height, steep=0.5):
    """Wind-packed snow along X: a long slope into the wind and a sharp lip away from it."""
    it = Item(name, seed)
    rng = it.rng
    pts = []
    for k in range(8):
        u = k / 7
        h = height * math.sin(math.pi * u) ** 0.8 * rng.uniform(0.85, 1.1)
        x = (u - 0.5) * length
        w = width * (0.35 + 0.65 * math.sin(math.pi * u))
        pts += [(x, -w * 0.62, -0.05), (x, w * 0.38, -0.05), (x, w * (0.5 - steep) * 0.5, h)]
    it.hull(pts, lambda co, n: mix(C['snowShade'], C['snow'], 0.25 + 0.75 * max(0.0, n.z)), smooth=False)
    return it


def snow_bank(name, seed):
    """Four metres of ploughed snow at the edge of an ice road: low and lumpy, so it never hides a wheel."""
    it = Item(name, seed)
    rng = it.rng
    for k in range(5):
        x = -2.0 + (k + 0.5) * 0.8
        w, h = rng.uniform(0.35, 0.55), rng.uniform(0.2, 0.36)
        it.hull([(x + dx * 0.55, dy * w, z) for dx in (-1, 1) for dy in (-1, 1) for z in (-0.05,)]
                + [(x + rng.uniform(-0.35, -0.1), rng.uniform(-0.15, 0.15), h), (x + rng.uniform(0.1, 0.35), rng.uniform(-0.15, 0.15), h * 0.9)],
                lambda co, n: mix(C['snowShade'], C['snow'], 0.2 + 0.8 * max(0.0, n.z)))
    return it


def ice_ridge(name, seed):
    """Lake ice that has heaved up along a crack: tilted slabs, blue where they've split."""
    it = Item(name, seed)
    rng = it.rng
    for k in range(8):
        x = -2.6 + k * 0.72 + rng.uniform(-0.2, 0.2)
        w, h, t = rng.uniform(0.7, 1.3), rng.uniform(0.7, 1.5), rng.uniform(0.18, 0.3)
        r = Matrix.Rotation(rng.uniform(-0.9, 0.9), 3, 'X') @ Matrix.Rotation(rng.uniform(-0.5, 0.5), 3, 'Y') @ rot_z(rng.uniform(-0.7, 0.7))
        tone = rng.uniform(0.9, 1.05)
        it.box((x, rng.uniform(-0.4, 0.4), h * 0.32), (w, t, h),
               lambda co, n, tone=tone: shade(mix(C['iceDeep'], C['iceLight'], abs(n.y) * 0.8 + 0.2 * max(0.0, n.z)), tone), rot=r)
    it.hull([(-3, -0.9, -0.05), (3, -0.8, -0.05), (-3, 0.9, -0.05), (3, 0.8, -0.05), (-1.5, 0, 0.28), (1.4, 0.1, 0.32)], C['snow'])
    return it


def ice_marker(name, seed):
    """How an ice road is marked: a spruce top stood in a heap of snow, a strip of pink tape on it."""
    it = kit.spruce(name, seed, 1.7, 0.42, 5)
    it.blob((0, 0, 0.05), (0.42, 0.42, 0.24), lambda co, n: mix(C['snowShade'], C['snow'], max(0.0, n.z)), jitter=0.15)
    it.box((0, 0, 1.0), (0.2, 0.2, 0.09), C['magenta'])
    return it


# --- Buildings ------------------------------------------------------------------------

def gable(it, w, d, h, ridge, wall, roof, eave=0.25, thick=0.1, at=(0, 0)):
    """A plain shed: walls w (X) by d (Y), a pitched roof whose ridge runs along X."""
    ox, oy = at
    it.box((ox, oy, h / 2), (w, d, h), wall)
    for sd in (-1, 1):
        x = ox + sd * w / 2
        it.hull([(x - sd * 0.06, oy - d / 2, h - 0.01), (x - sd * 0.06, oy + d / 2, h - 0.01), (x, oy - d / 2, h - 0.01), (x, oy + d / 2, h - 0.01),
                 (x, oy, ridge), (x - sd * 0.06, oy, ridge)], wall)
        y = oy + sd * (d / 2 + eave)
        drop = (ridge - h) * eave / (d / 2)
        it.hull([(ox - w / 2 - eave, y, h - drop), (ox + w / 2 + eave, y, h - drop), (ox - w / 2 - eave, oy, ridge), (ox + w / 2 + eave, oy, ridge),
                 (ox - w / 2 - eave, y, h - drop + thick), (ox + w / 2 + eave, y, h - drop + thick), (ox - w / 2 - eave, oy, ridge + thick),
                 (ox + w / 2 + eave, oy, ridge + thick)], roof)


def boards(it, base, lo=0.86, hi=1.08):
    rng = it.rng
    return lambda co, n: shade(base, rng.uniform(lo, hi))


ICE_HUTS = {'A': ('teal', 2.4, 1.9), 'B': ('mustard', 2.0, 1.8)}


def ice_hut(name, seed, which):
    """An ice-fishing shack on runners, with a stovepipe, a door, a sled of gear and a hole in the ice beside it."""
    paint, w, d = ICE_HUTS[which]
    it = Item(name, seed)
    h = 1.95
    for y in (-0.6, 0.6):
        it.box((0, y, 0.08), (w + 0.7, 0.1, 0.16), C['woodDark'])
    it.box((0, 0, 0.16 + h / 2), (w, d, h), C[paint])
    it.box((0, 0, 0.16 + h + 0.05), (w + 0.3, d + 0.35, 0.1), C['tinDark'])
    it.box((0, 0, 0.16 + h + 0.15), (w + 0.2, d + 0.25, 0.12), C['snow'])
    it.box((-0.55, d / 2 + 0.02, 1.02), (0.7, 0.04, 1.62), shade(C[paint], 0.7))
    it.box((0.5, d / 2 + 0.02, 1.35), (0.6, 0.04, 0.5), C['cream'])
    it.tube((w / 2 - 0.35, -0.3, h), (w / 2 - 0.35, -0.3, h + 0.95), 0.07, C['graphite'], sides=6)
    # The hole, an upturned pail to sit on, a rod.
    it.tube((1.9, 0.9, 0), (1.9, 0.9, 0.03), 0.3, C['iceDeep'], sides=8)
    it.tube((2.45, 0.75, 0), (2.45, 0.75, 0.36), 0.15, C['cream'], sides=7, r2=0.18)
    it.tube((2.1, 0.8, 0.02), (1.8, 1.0, 0.75), 0.012, C['graphite'], sides=3, caps=False)
    return it


def ice_hut_glow(name, seed, which):
    d = ICE_HUTS[which][2]
    it = Item(name, seed)
    it.box((0.5, d / 2 + 0.045, 1.35), (0.5, 0.02, 0.4), C['glow'])
    return it


def cabin(name, seed, snow):
    """A log cabin with a porch, a chimney and a stack of firewood."""
    it = Item(name, seed)
    rng = it.rng
    w, d, h, ridge = 6.0, 4.4, 2.5, 4.3
    roof = C['snow'] if snow else C['tinDark']
    gable(it, w, d, h, ridge, C['woodDark'], roof, eave=0.55, thick=0.28 if snow else 0.1)
    courses = 8
    for k in range(courses):
        z = h * (k + 0.5) / courses
        tone = rng.uniform(0.85, 1.1)
        for sd in (-1, 1):
            it.tube((-w / 2 - 0.25, sd * d / 2, z), (w / 2 + 0.25, sd * d / 2, z), h / courses / 2, shade(C['wood'], tone), sides=5)
    it.box((-1.0, d / 2 + 0.17, 1.02), (0.95, 0.06, 2.0), C['barn'])
    for x in (0.8, 2.1, -2.3):
        it.box((x, d / 2 + 0.16, 1.45), (0.95, 0.06, 0.95), C['cream'])
    # Porch: a roof on two posts.
    for x in (-2.4, 0.4):
        it.tube((x, d / 2 + 1.5, 0), (x, d / 2 + 1.5, 2.2), 0.07, C['wood'], sides=5)
    it.box((-1.0, d / 2 + 0.95, 0.1), (3.4, 1.4, 0.2), C['woodGrey'])
    it.hull([(-2.8, d / 2, 2.5), (0.8, d / 2, 2.5), (-2.8, d / 2 + 1.8, 2.15), (0.8, d / 2 + 1.8, 2.15), (-2.8, d / 2, 2.62), (0.8, d / 2, 2.62),
             (-2.8, d / 2 + 1.8, 2.3), (0.8, d / 2 + 1.8, 2.3)], roof)
    it.box((1.9, -0.6, 4.3), (0.7, 0.7, 1.5), C['granite'])
    for r in range(3):
        for c in range(7 - r):
            it.tube((1.3 + c * 0.24 + r * 0.12, d / 2 + 0.25, 0.12 + r * 0.21), (1.3 + c * 0.24 + r * 0.12, d / 2 + 0.7, 0.12 + r * 0.21), 0.11,
                    lambda co, n: C['logEnd'] if abs(n.y) > 0.7 else C['log'], sides=5)
    return it


def cabin_glow(name, seed):
    it = Item(name, seed)
    for x in (0.8, 2.1, -2.3):
        for dx in (-0.21, 0.21):
            it.box((x + dx, 4.4 / 2 + 0.2, 1.45), (0.34, 0.02, 0.76), C['glow'])
    return it


def grain_bin(name, seed):
    """Two corrugated steel grain bins, side by side."""
    it = Item(name, seed)
    for x, r, h in ((-2.6, 2.3, 4.8), (2.4, 2.0, 4.0)):
        n, rows = 14, 5
        for k in range(rows):
            it.tube((x, 0, h * k / rows), (x, 0, h * (k + 1) / rows - 0.04), r - 0.02 * (k % 2), shade(C['tin'], 1.04 if k % 2 else 0.95),
                    sides=n, caps=False)
        it.tube((x, 0, h - 0.04), (x, 0, h + r * 0.55), r + 0.12, C['tinDark'], sides=n, r2=0.25)
        it.tube((x, 0, h + r * 0.55), (x, 0, h + r * 0.55 + 0.25), 0.28, C['tin'], sides=8)
        it.box((x + 0.4, r, 1.0), (0.8, 0.08, 1.7), C['tinDark'])
        for dx in (-0.2, 0.2):
            it.tube((x - 0.7 + dx, r + 0.1, 0.2), (x - 0.7 + dx, r + 0.1, h), 0.025, C['steelDark'], sides=3, caps=False)
    it.tube((-6.2, 1.5, 0.3), (-2.8, 0, 6.4), 0.16, C['barn'], sides=6)
    it.tube((-5.2, 1.0, 0.2), (-4.4, 0.7, 3.4), 0.05, C['steelDark'], sides=4)
    return it


def windpump(name, seed):
    """A farm windpump on a lattice tower, with a stock tank at its foot."""
    it = Item(name, seed)
    h = 8.0
    for sx in (-1, 1):
        for sy in (-1, 1):
            it.tube((sx * 1.0, sy * 1.0, 0), (sx * 0.12, sy * 0.12, h), 0.045, C['steelDark'], sides=4, caps=False)
    for k in range(4):
        z = h * (0.12 + 0.2 * k)
        r = 1.0 - 0.88 * z / h
        for a in range(4):
            p, q = (V((r * math.cos(TAU * (a + b) / 4 + TAU / 8), r * math.sin(TAU * (a + b) / 4 + TAU / 8), z)) * 1.0 for b in (0, 1))
            it.tube((p.x * 1.41, p.y * 1.41, z), (q.x * 1.41, q.y * 1.41, z), 0.025, C['steel'], sides=3, caps=False)
    hub = V((0, 0.55, h + 0.2))
    it.tube((0, -0.5, h + 0.2), tuple(hub), 0.08, C['steelDark'], sides=5)
    for k in range(12):
        a = TAU * k / 12
        out, side = V((math.cos(a), 0, math.sin(a))), V((-math.sin(a), 0, math.cos(a)))
        it.poly([hub + out * 0.35 - side * 0.06, hub + out * 1.45 - side * 0.22, hub + out * 1.45 + side * 0.22 + V((0, 0.1, 0)), hub + out * 0.35 + side * 0.06],
                shade(C['tin'], 0.95 + 0.08 * (k % 2)), both=True)
    it.poly([(0, -0.5, h + 0.2), (0, -2.0, h + 0.75), (0, -2.2, h + 0.2), (0, -2.0, h - 0.3)], C['barn'], both=True)
    it.tube((2.2, 0.3, 0), (2.2, 0.3, 0.55), 1.1, C['tinDark'], sides=12)
    it.tube((2.2, 0.3, 0.5), (2.2, 0.3, 0.57), 1.0, C['sky'], sides=12)
    return it


def barn(name, seed):
    """A weathered red barn with a gambrel roof, big doors and a loft hatch."""
    it = Item(name, seed)
    w, d, h = 9.0, 7.0, 3.2
    rng = it.rng
    side = [(-d / 2, 0), (-d / 2, h), (-d / 2 * 0.62, h + 2.0), (0, h + 2.9), (d / 2 * 0.62, h + 2.0), (d / 2, h), (d / 2, 0)]
    # The end with the doors looks down the road's side: turn it with `turn` when planting.
    it.hull([(x, y, z) for x in (-w / 2, w / 2) for y, z in side], boards(it, C['barn']))
    for a, b in ((1, 2), (2, 3), (3, 4), (4, 5)):
        (y0, z0), (y1, z1) = side[a], side[b]
        n = V((0, z0 - z1, y1 - y0)).normalized() * 0.09
        if n.z < 0:
            n = -n
        it.hull([(x, y + k * n.y, z + k * n.z) for x in (-w / 2 - 0.35, w / 2 + 0.35) for y, z in ((y0, z0), (y1, z1)) for k in (0.1, 1.2)],
                shade(C['tinDark'], rng.uniform(0.9, 1.05)))
    y = d / 2 + 0.03
    for x in (-2.6, 2.6):
        it.box((x, y, 1.35), (2.2, 0.06, 2.6), C['barnDark'])
        for r in (0.86, -0.86):
            it.box((x, y + 0.04, 1.35), (2.9, 0.03, 0.14), C['cream'], rot=Matrix.Rotation(r, 3, 'Y'))
        it.box((x, y + 0.03, 2.65), (2.3, 0.05, 0.14), C['cream'])
    for x in (-0.4, 0.4):
        it.box((x, y, 1.9), (0.6, 0.06, 0.8), C['cream'])
        it.box((x, y + 0.02, 1.9), (0.46, 0.06, 0.66), C['glass'])
    return it


def fence(name, seed):
    """Four metres of post-and-wire fence along X."""
    it = Item(name, seed)
    for x in (-1.0, 1.0):
        it.tube((x, 0, 0), (x + 0.03, 0.02, 1.2), 0.05, C['woodGrey'], sides=4, r2=0.045)
    for z in (0.4, 0.75, 1.08):
        it.tube((-2, 0, z), (2, 0, z), 0.012, C['steel'], sides=3, caps=False)
    return it


def snow_fence(name, seed):
    """Four metres of slatted snow fence, leaning a little, with the drift it has caught."""
    it = Item(name, seed)
    rng = it.rng
    for x in (-1.9, 0.0):
        it.box((x, 0, 0.75), (0.07, 0.07, 1.5), C['steelDark'])
    for k in range(16):
        x = -1.9 + k * 0.25
        it.box((x, 0.03, 0.78 + rng.uniform(-0.03, 0.03)), (0.09, 0.02, 1.15), shade(C['barn'], rng.uniform(0.85, 1.15)))
    for z in (0.5, 1.1):
        it.box((0, 0.045, z), (4.0, 0.01, 0.03), C['steel'])
    it.hull([(-2, -0.2, -0.05), (2, -0.2, -0.05), (-2, -1.9, -0.05), (2, -1.9, -0.05), (-1.8, -0.5, 0.5), (1.8, -0.6, 0.62)], C['snow'])
    return it


# --- Work sites -----------------------------------------------------------------------

def log_deck(name, seed):
    """A landing full of cut logs, ends to the road, held by two stakes."""
    it = Item(name, seed)
    rng = it.rng
    r = 0.24
    for row in range(5):
        for k in range(13 - row):
            x = (k - (12 - row) / 2) * r * 2.02
            z = r + row * r * 1.75
            y = rng.uniform(-0.25, 0.25)
            it.tube((x, -2.6 + y, z), (x, 2.6 + y, z), r * rng.uniform(0.82, 1.0),
                    lambda co, n, tone=rng.uniform(0.88, 1.1): shade(C['logEnd'] if abs(n.y) > 0.7 else C['log'], tone), sides=6)
    for x in (-3.45, 3.45):
        for y in (-1.4, 1.4):
            it.tube((x, y, 0), (x * 1.04, y, 2.0), 0.08, C['woodDark'], sides=4)
    return it


def slash(name, seed):
    """Branches and tops the loggers left in a heap."""
    it = Item(name, seed)
    rng = it.rng
    for _ in range(16):
        a, tilt = rng.uniform(0, TAU), rng.uniform(-0.1, 0.55)
        length = rng.uniform(0.9, 1.9)
        d = V((math.cos(a) * math.cos(tilt), math.sin(a) * math.cos(tilt), math.sin(tilt))) * length
        c = V((rng.uniform(-0.7, 0.7), rng.uniform(-0.5, 0.5), rng.uniform(0.1, 0.45)))
        it.tube(tuple(c - d * 0.5), tuple(c + d * 0.5), 0.05, C['woodGrey'] if rng.random() < 0.5 else C['bark'], sides=3, r2=0.015, caps=False)
    return it


def heap(name, seed, radius, height, base, dark, streak, n=14):
    """A tipped heap: a cone with a blunt top and gullies down its sides."""
    it = Item(name, seed)
    rng = it.rng
    bm = it.bm
    rings = []
    for r, z in ((1.0, -0.3 / height), (0.66, 0.36), (0.34, 0.72), (0.1, 0.98)):
        ring = []
        for k in range(n):
            a = TAU * k / n
            rr = radius * r * (1 + (0.09 if k % 2 else -0.07) * (1 - z) + rng.uniform(-0.05, 0.05))
            ring.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), height * z)))
        rings.append(ring)
    faces = []
    for a, b in zip(rings, rings[1:]):
        for k in range(n):
            faces.append(bm.faces.new([a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]]))
    faces.append(bm.faces.new(rings[-1]))
    kit.bmesh.ops.recalc_face_normals(bm, faces=faces)
    for f in faces:
        f.normal_update()

    def colour(co, nn):
        c = mix(dark, base, 0.4 + 0.6 * rng.random())
        return mix(c, streak, 0.5) if math.sin(math.atan2(co.y, co.x) * 3 + seed) > 0.55 else c

    it._paint(faces, colour)
    return it


def headframe(name, seed):
    """A mine's headframe: a raked steel tower over the shaft with two sheave wheels, and the hoist house behind."""
    it = Item(name, seed)
    h = 13.0
    steel = C['steelDark']
    for sx in (-1, 1):
        for sy in (-1, 1):
            it.tube((sx * 1.7, sy * 1.7, 0), (sx * 1.0, sy * 1.0, h), 0.15, steel, sides=4, caps=False)
        it.tube((-7.0, sx * 1.8, 0), (-0.8, sx * 1.0, h - 0.5), 0.18, steel, sides=4, caps=False)
    for k in range(5):
        z0, z1 = h * k / 5, h * (k + 1) / 5
        r0, r1 = 1.7 - 0.7 * z0 / h, 1.7 - 0.7 * z1 / h
        for (ax, ay), (bx, by) in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
            it.tube((ax * r1, ay * r1, z1), (bx * r1, by * r1, z1), 0.07, steel, sides=3, caps=False)
            it.tube((ax * r0, ay * r0, z0), (bx * r1, by * r1, z1), 0.05, steel, sides=3, caps=False)
    it.box((0, 0, h * 0.62), (2.5, 2.5, 2.6), boards(it, C['tin'], 0.93, 1.05))
    it.box((0, 0, h + 0.1), (3.0, 2.8, 0.2), steel)
    for y in (-0.5, 0.5):
        it.tube((-0.4, y - 0.07, h + 1.2), (-0.4, y + 0.07, h + 1.2), 1.1, C['barn'], sides=14, caps=False)
        it.tube((-0.4, y - 0.04, h + 1.2), (-0.4, y + 0.04, h + 1.2), 0.25, steel, sides=8)
        for k in range(4):
            a = math.pi * k / 4
            it.tube((-0.4 - 1.05 * math.cos(a), y, h + 1.2 - 1.05 * math.sin(a)), (-0.4 + 1.05 * math.cos(a), y, h + 1.2 + 1.05 * math.sin(a)),
                    0.04, steel, sides=3, caps=False)
        it.tube((-1.4, y, h + 1.6), (-10.5, y, 2.8), 0.03, C['graphite'], sides=3, caps=False)
    gable(it, 5.0, 5.0, 3.6, 5.2, boards(it, C['tin'], 0.9, 1.05), C['barn'], at=(-11.0, 0))
    it.box((-11.0, 2.53, 1.4), (2.2, 0.06, 2.6), C['tinDark'])
    return it


def wheel(it, x, y, r, w, rim, sides=12):
    it.tube((x, y - w / 2, r), (x, y + w / 2, r), r, C['rubber'], sides=sides)
    it.tube((x, y - w / 2 - 0.02, r), (x, y + w / 2 + 0.02, r), r * 0.52, rim, sides=8)


def haul_truck(name, seed):
    """A mine haul truck, parked side-on to the road: taller than a house."""
    it = Item(name, seed)
    y = C['plant']
    for x, w in ((2.6, 0.9), (-2.4, 1.3)):
        for sd in (-1, 1):
            wheel(it, x, sd * 1.75, 1.25, w, C['plantDark'])
    it.box((0.1, 0, 1.75), (7.0, 1.9, 0.8), C['plantDark'])
    it.box((3.3, 0, 2.6), (1.7, 3.6, 1.2), y)
    it.box((4.18, 0, 2.3), (0.06, 1.8, 1.2), C['graphite'])
    it.box((3.0, 0.95, 3.85), (1.5, 1.5, 1.3), y)
    it.box((3.0, 0.95, 4.0), (1.54, 1.54, 0.7), C['glass'])
    # The box: a deep V with a canopy over the cab.
    it.hull([(1.9, sd * 2.1, 3.0) for sd in (-1, 1)] + [(-4.2, sd * 2.1, 3.2) for sd in (-1, 1)] + [(1.2, sd * 1.4, 2.3) for sd in (-1, 1)]
            + [(-3.4, sd * 1.4, 2.0) for sd in (-1, 1)] + [(2.1, sd * 2.2, 4.8) for sd in (-1, 1)] + [(-4.6, sd * 2.2, 4.3) for sd in (-1, 1)], y)
    it.box((3.0, 0, 4.85), (2.6, 4.3, 0.16), y)
    it.hull([(1.6, -1.8, 4.6), (1.6, 1.8, 4.6), (-4.1, -1.8, 4.3), (-4.1, 1.8, 4.3), (-0.4, 0.2, 5.7), (-2.4, -0.3, 5.5)], C['spoil'])
    for k in range(5):
        it.box((3.9, 1.9, 0.5 + k * 0.4), (0.5, 0.06, 0.06), C['hazard'])
    return it


def conveyor(name, seed):
    """A gravel plant's stacker: a long belt on wheels, tipping onto a pile."""
    it = heap(name, seed, 5.0, 3.9, C['gravel'], C['gravelDark'], C['canvas'])
    a, b = V((10.5, 0, 0.9)), V((0.4, 0, 5.4))
    along = (b - a).normalized()
    up = V((0, 1, 0)).cross(along)
    if up.z < 0:
        up = -up
    for y in (-0.5, 0.5):
        for lift in (0.0, 0.55):
            it.tube(tuple(a + up * lift + V((0, y, 0))), tuple(b + up * lift + V((0, y, 0))), 0.05, C['plant'], sides=4, caps=False)
        for k in range(8):
            p, q = a.lerp(b, k / 8), a.lerp(b, (k + 1) / 8)
            it.tube(tuple(p + V((0, y, 0)) + up * (0.55 * (k % 2))), tuple(q + V((0, y, 0)) + up * (0.55 * ((k + 1) % 2))), 0.03, C['plantDark'], sides=3, caps=False)
    it.hull([tuple(p + V((0, y, 0)) + up * u) for p in (a, b) for y in (-0.42, 0.42) for u in (0.56, 0.64)], C['graphite'])
    for y in (-1.1, 1.1):
        it.tube((6.6, y, 0.4), (5.6, y * 0.45, 3.0), 0.07, C['plantDark'], sides=4, caps=False)
        wheel(it, 6.6, y, 0.45, 0.3, C['plant'], sides=9)
    it.hull([(9.6, -1, 2.6), (12.0, -1, 2.6), (9.6, 1, 2.6), (12.0, 1, 2.6), (10.3, -0.4, 1.3), (11.3, -0.4, 1.3), (10.3, 0.4, 1.3), (11.3, 0.4, 1.3)], C['plant'])
    for x in (9.8, 11.8):
        for y in (-0.9, 0.9):
            it.tube((x, y, 0), (x, y, 2.4), 0.06, C['steelDark'], sides=4, caps=False)
    return it


def digger(name, seed):
    """A tracked excavator, boom folded, bucket on the ground."""
    it = Item(name, seed)
    for y in (-1.1, 1.1):
        it.hull([(x, y + dy, z) for dy in (-0.3, 0.3) for x, z in ((-1.7, 0.0), (1.7, 0.0), (2.1, 0.45), (1.7, 0.85), (-1.7, 0.85), (-2.1, 0.45))], C['graphite'])
    it.tube((0, 0, 0.7), (0, 0, 1.15), 0.7, C['steelDark'], sides=10)
    it.box((-0.7, 0, 1.75), (2.9, 2.5, 1.1), C['plant'])
    it.box((0.95, 0.75, 2.1), (1.3, 1.0, 1.75), C['plant'])
    it.box((1.0, 0.75, 2.4), (1.34, 1.04, 0.85), C['glass'])
    pts = [V((0.9, -0.35, 1.7)), V((3.2, -0.35, 4.6)), V((5.4, -0.35, 3.9)), V((6.0, -0.35, 1.2))]
    for p, q, w in ((0, 1, 0.26), (1, 2, 0.24), (2, 3, 0.18)):
        it.tube(tuple(pts[p]), tuple(pts[q]), w, C['plant'], sides=4, r2=w * 0.8)
    it.tube((1.5, -0.35, 1.6), (3.0, -0.35, 3.9), 0.07, C['chrome'], sides=5)
    it.hull([(5.4, -0.9, 0.1), (5.4, 0.2, 0.1), (6.3, -0.9, 0.0), (6.3, 0.2, 0.0), (6.4, -0.9, 1.1), (6.4, 0.2, 1.1), (5.7, -0.9, 1.2), (5.7, 0.2, 1.2)], C['steelDark'])
    return it


# --- People ---------------------------------------------------------------------------

SKINS = ('skinA', 'skinB', 'skinC', 'skinD')


def person(it, coat, legs, skin, hat=None, pose='stand', winter=False, at=(0, 0), turn=0.0, sit=None, size=1.0, hair='barkDark', vest=False):
    """One made-up person, about 1.7 m, facing +Y. Everyone is a fan of
    something and nobody is anybody: no faces, just coats and hats.
    `sit` is a seat's height."""
    rng = it.rng
    r = rot_z(turn)

    def P(x, y, z):
        p = r @ V((x * size, y * size, z * size))
        return (p.x + at[0], p.y + at[1], p.z)

    puff = 1.18 if winter else 1.0
    hip = 0.86 if sit is None else sit / size + 0.08
    # Legs and boots.
    for sd in (-1, 1):
        if sit is None:
            foot = (sd * 0.11, 0.02 + 0.05 * sd * rng.uniform(-1, 1), 0)
            it.tube(P(*foot), P(sd * 0.08, 0, hip), 0.075 * size * puff, legs, sides=4, r2=0.095 * size * puff, caps=False)
            it.box(P(foot[0], foot[1] + 0.05, 0.05), (0.11 * size, 0.27 * size, 0.1 * size), C['graphite'], rot=r)
        else:
            it.tube(P(sd * 0.1, 0, hip), P(sd * 0.12, 0.42, hip), 0.085 * size * puff, legs, sides=4, caps=False)
            it.tube(P(sd * 0.12, 0.42, hip), P(sd * 0.12, 0.44, 0), 0.07 * size * puff, legs, sides=4)
    # Coat: narrow at the waist, broad at the shoulder.
    top = hip + 0.56
    it.hull([P(sx * 0.17 * puff, sy * 0.11 * puff, hip - (0.12 if winter else 0.03)) for sx in (-1, 1) for sy in (-1, 1)]
            + [P(sx * 0.215 * puff, sy * 0.11 * puff, top - 0.08) for sx in (-1, 1) for sy in (-1, 1)]
            + [P(sx * 0.09, sy * 0.07, top + 0.03) for sx in (-1, 1) for sy in (-1, 1)],
            C['vest'] if vest else coat)
    if vest:
        for z in (hip + 0.14, hip + 0.32):
            it.box(P(0, 0, z), (0.42 * size * puff, 0.235 * size * puff, 0.05 * size), C['vestBand'], rot=r)
    # Arms: shoulder, elbow, hand.
    s = lambda sd: (sd * 0.24 * puff, 0, top - 0.09)  # noqa: E731
    arms = {
        'stand': [((sd * 0.29, 0.02, top - 0.36), (sd * 0.26, 0.12, top - 0.58)) for sd in (-1, 1)],
        'pockets': [((sd * 0.34, -0.04, top - 0.33), (sd * 0.2, 0.09, top - 0.52)) for sd in (-1, 1)],
        'wave': [((-0.29, 0.02, top - 0.36), (-0.26, 0.12, top - 0.58)), ((0.42, 0.04, top + 0.06), (0.36, 0.08, top + 0.4))],
        'cheer': [((sd * 0.4, 0.02, top + 0.1), (sd * 0.33, 0.06, top + 0.45)) for sd in (-1, 1)],
        'camera': [((sd * 0.33, 0.12, top - 0.2), (sd * 0.08, 0.27, top + 0.1)) for sd in (-1, 1)],
        'flag': [((-0.29, 0.02, top - 0.36), (-0.22, 0.14, top - 0.55)), ((0.46, 0.1, top - 0.1), (0.62, 0.24, top + 0.1))],
        'mug': [((-0.3, 0.02, top - 0.34), (-0.12, 0.25, top - 0.25)), ((0.29, 0.02, top - 0.36), (0.26, 0.12, top - 0.58))],
    }[pose]
    for sd, (elbow, hand) in zip((-1, 1), arms):
        w = 0.055 * size * puff
        it.tube(P(*s(sd)), P(*elbow), w, coat, sides=4, caps=False)
        it.tube(P(*elbow), P(*hand), w, coat, sides=4, r2=w * 0.8, caps=False)
        it.box(P(*hand), (0.08 * size, 0.08 * size, 0.09 * size), C['graphite'] if winter else skin, rot=r)
    # Head, hair and hat.
    hz = top + 0.17
    it.blob(P(0, 0.01, hz), (0.105 * size, 0.115 * size, 0.135 * size), skin, jitter=0.0)
    if winter:
        it.blob(P(0, -0.03, hz + 0.01), (0.15 * size, 0.13 * size, 0.165 * size), shade(coat, 0.85), jitter=0.06)
        if hat:
            it.tube(P(0, 0.0, hz + 0.05), P(0, 0.0, hz + 0.21), 0.135 * size, hat, sides=6, r2=0.07 * size)
            it.blob(P(0, 0, hz + 0.24), (0.05 * size,) * 3, C['cream'], jitter=0)
    elif hat:
        it.tube(P(0, 0, hz + 0.045), P(0, 0, hz + 0.15), 0.125 * size, hat, sides=6, r2=0.09 * size)
        it.box(P(0, 0.13, hz + 0.055), (0.17 * size, 0.14 * size, 0.02 * size), shade(hat, 0.85), rot=r)
    else:
        it.blob(P(0, -0.03, hz + 0.04), (0.118 * size, 0.115 * size, 0.12 * size), C[hair], jitter=0.05)
    return P, top


def one_person(name, seed, **kw):
    it = Item(name, seed)
    person(it, **kw)
    return it


def marshal(name, seed, winter):
    """A marshal: orange vest over the coat, a yellow flag held out, a radio on the hip."""
    it = Item(name, seed)
    P, top = person(it, C['navy'], C['black'], C['skinB'], hat=C['vest'], pose='flag', winter=winter, vest=True)
    hand = V(P(0.62, 0.24, top + 0.1))
    it.tube(tuple(hand - V((0, 0, 0.25))), tuple(hand + V((0.1, 0.05, 0.75))), 0.014, C['woodPale'], sides=4)
    tip = hand + V((0.1, 0.05, 0.75))
    it.poly([tip, tip + V((0.5, 0.05, -0.08)), tip + V((0.42, 0.0, -0.42)), tip + V((-0.05, -0.02, -0.38))], C['hazard'], both=True)
    it.box(P(-0.23, 0.05, 0.9), (0.07, 0.05, 0.16), C['graphite'])
    return it


def photographer(name, seed):
    it = Item(name, seed)
    P, top = person(it, C['khaki'], C['black'], C['skinA'], hat=C['moss2'], pose='camera')
    it.box(P(0, 0.27, top + 0.15), (0.17, 0.1, 0.12), C['graphite'])
    it.tube(P(0, 0.3, top + 0.15), P(0, 0.58, top + 0.15), 0.05, C['graphite'], sides=6, r2=0.065)
    return it


# --- What they came in, and what they brought -------------------------------------------

def parked(name, seed, kind, paint):
    """An old truck or wagon parked nose along +X: boxy, plain and a bit faded, so it never upstages yours."""
    it = Item(name, seed)
    body, dark = C[paint], shade(C[paint], 0.72)
    for x in (1.4, -1.35):
        for sd in (-1, 1):
            wheel(it, x, sd * 0.74, 0.37, 0.24, C['steel'], sides=10)
    it.box((0, 0, 0.78), (4.5, 1.7, 0.5), body)
    it.box((0, 0, 0.55), (4.4, 1.5, 0.16), C['graphite'])
    for x in (2.28, -2.28):
        it.box((x, 0, 0.6), (0.12, 1.72, 0.18), C['steel'])
    it.hull([(2.2, sd * 0.82, 1.0) for sd in (-1, 1)] + [(0.7, sd * 0.84, 1.0) for sd in (-1, 1)] + [(2.15, sd * 0.76, 1.12) for sd in (-1, 1)]
            + [(0.75, sd * 0.78, 1.2) for sd in (-1, 1)], body)
    back = -0.75 if kind == 'pickup' else -2.15
    lower, upper = (0.85, back), (0.35, back + 0.12)
    it.hull([(x, sd * 0.83, 1.02) for x in lower for sd in (-1, 1)] + [(x, sd * 0.7, 1.66) for x in upper for sd in (-1, 1)], C['glass'])
    it.box(((upper[0] + upper[1]) / 2, 0, 1.68), (upper[0] - upper[1] + 0.1, 1.46, 0.07), body)
    for x in ((lower[0] + back) / 2,) if kind == 'pickup' else (0.0, -1.1):
        for sd in (-1, 1):
            it.box((x, sd * 0.765, 1.34), (0.09, 0.09, 0.66), body)
    if kind == 'pickup':
        for sd in (-1, 1):
            it.box((-1.5, sd * 0.79, 1.13), (1.45, 0.1, 0.24), body)
        it.box((-2.22, 0, 1.13), (0.08, 1.6, 0.24), dark)
        it.box((-1.3, 0.1, 1.15), (0.7, 0.6, 0.36), C['sky'])
    else:
        it.box((-0.9, 0, 1.78), (1.7, 1.1, 0.12), C['canvas'])
    for sd in (-1, 1):
        it.box((2.26, sd * 0.62, 0.88), (0.05, 0.24, 0.2), C['cream'])
        it.box((-2.27, sd * 0.72, 0.88), (0.05, 0.14, 0.24), C['hot'])
    return it


def camper(name, seed):
    """A small egg-shaped trailer with a striped awning out over the door."""
    it = Item(name, seed)
    side = [(-1.9, 0.5), (-2.1, 1.1), (-1.8, 2.0), (-1.1, 2.4), (1.0, 2.4), (1.8, 2.0), (2.0, 1.2), (1.8, 0.5)]
    it.hull([(x, sd * 0.95, z) for x, z in side for sd in (-1, 1)], lambda co, n: C['sky'] if co.z < 1.15 else C['cream'])
    for sd in (-1, 1):
        wheel(it, -0.1, sd * 0.86, 0.33, 0.2, C['steel'], sides=10)
    it.tube((1.9, 0, 0.5), (2.9, 0, 0.45), 0.05, C['steelDark'], sides=4)
    it.tube((2.7, 0, 0), (2.7, 0, 0.5), 0.04, C['steelDark'], sides=4)
    y = 0.97
    it.box((0.9, y, 1.3), (0.65, 0.04, 1.5), C['tin'])
    it.box((-0.6, y, 1.6), (1.1, 0.04, 0.55), C['glass'])
    for k in range(6):
        x = -1.5 + k * 0.5
        c = C['barn'] if k % 2 else C['cream']
        it.poly([(x, 0.95, 2.25), (x + 0.5, 0.95, 2.25), (x + 0.5, 2.6, 1.95), (x, 2.6, 1.95)], c, both=True)
    for x in (-1.45, 1.45):
        it.tube((x, 2.55, 0), (x, 2.55, 1.95), 0.025, C['steel'], sides=3, caps=False)
    return it


def sled(name, seed):
    """A snowmobile, nose along +X, with a freight sled behind it."""
    it = Item(name, seed)
    it.hull([(x, sd * w, z) for sd in (-1, 1) for x, w, z in ((1.25, 0.18, 0.45), (0.9, 0.36, 0.3), (0.0, 0.34, 0.3), (0.75, 0.3, 0.75), (0.1, 0.24, 0.85))], C['mustard'])
    it.poly([(0.72, -0.24, 0.78), (0.72, 0.24, 0.78), (0.42, 0.2, 1.2), (0.42, -0.2, 1.2)], C['glass'], both=True)
    it.box((-0.55, 0, 0.62), (1.25, 0.36, 0.26), C['graphite'])
    it.hull([(x, sd * 0.2, z) for sd in (-1, 1) for x, z in ((0.1, 0.05), (-1.25, 0.02), (-1.4, 0.25), (-1.2, 0.42), (0.1, 0.42))], C['rubber'])
    for sd in (-1, 1):
        it.box((0.85, sd * 0.5, 0.06), (1.1, 0.12, 0.04), C['barn'])
        it.tube((0.8, sd * 0.5, 0.08), (0.7, sd * 0.25, 0.4), 0.03, C['steelDark'], sides=3, caps=False)
        it.box((-3.0, sd * 0.35, 0.08), (1.9, 0.08, 0.06), C['woodDark'])
    it.box((-3.0, 0, 0.3), (1.6, 0.75, 0.34), C['wood'])
    it.box((-3.1, 0, 0.58), (1.2, 0.6, 0.26), C['canvas'])
    it.tube((-1.4, 0, 0.25), (-2.2, 0, 0.2), 0.025, C['steelDark'], sides=3, caps=False)
    return it


def tent(name, seed, paint):
    """A two-pole ridge tent, its door to the road."""
    it = Item(name, seed)
    c = C[paint]
    w, d, h = 1.15, 1.5, 1.35
    foot = [(-w, -d, 0), (w, -d, 0), (w, d, 0), (-w, d, 0)]
    f, b = (0, d, h), (0, -d, h * 0.92)
    it.poly([foot[1], foot[2], f, b], c, both=True)
    it.poly([foot[3], foot[0], b, f], shade(c, 0.86), both=True)
    it.poly([foot[0], foot[1], b], shade(c, 0.8), both=True)
    it.poly([foot[2], (0.25, d, 0), f], shade(c, 1.1), both=True)
    it.poly([(-0.25, d, 0), foot[3], f], shade(c, 1.1), both=True)
    it.poly([(0.25, d - 0.03, 0), (-0.25, d - 0.03, 0), (0, d - 0.03, h - 0.02)], C['graphite'], both=True)
    for p, q in ((f, (0, d + 1.1, 0)), (b, (0, -d - 1.1, 0))):
        it.tube(p, q, 0.012, C['cream'], sides=3, caps=False)
    return it


def canopy(name, seed, paint):
    """A pop-up canopy with a trestle table: a marshal's post, a cook's corner, or just shade."""
    it = Item(name, seed)
    r, h = 1.5, 2.15
    for sx in (-1, 1):
        for sy in (-1, 1):
            it.tube((sx * r, sy * r, 0), (sx * r, sy * r, h), 0.03, C['steel'], sides=4, caps=False)
    peak = (0, 0, h + 0.85)
    ring = [(-r - 0.05, -r - 0.05), (r + 0.05, -r - 0.05), (r + 0.05, r + 0.05), (-r - 0.05, r + 0.05)]
    for k in range(4):
        (x0, y0), (x1, y1) = ring[k], ring[(k + 1) % 4]
        c = shade(C[paint], 1.0 if k % 2 else 0.88)
        it.poly([(x0, y0, h), (x1, y1, h), peak], c, both=True)
        it.poly([(x0, y0, h - 0.28), (x1, y1, h - 0.28), (x1, y1, h), (x0, y0, h)], shade(c, 0.94), both=True)
    it.box((0, 0.5, 0.74), (2.0, 0.7, 0.05), C['woodPale'])
    for sx in (-0.8, 0.8):
        it.box((sx, 0.5, 0.37), (0.05, 0.6, 0.72), C['steelDark'])
    it.box((-0.4, 0.5, 0.88), (0.36, 0.26, 0.22), C['graphite'])
    it.tube((0.4, 0.45, 0.76), (0.4, 0.45, 1.02), 0.1, C['tin'], sides=7)
    return it


def chairs(name, seed):
    """Two folding chairs and a cooler."""
    it = Item(name, seed)
    for x, c, turn in ((-0.75, 'teal', 0.15), (0.45, 'barn', -0.2)):
        r = rot_z(turn)
        put = lambda p, x=x, r=r: tuple(r @ V(p) + V((x, 0, 0)))  # noqa: E731
        it.box(put((0, 0, 0.42)), (0.5, 0.45, 0.04), C[c], rot=r)
        it.box(put((0, -0.27, 0.72)), (0.5, 0.04, 0.5), C[c], rot=r @ Matrix.Rotation(0.2, 3, 'X'))
        for sx in (-0.24, 0.24):
            it.tube(put((sx, 0.24, 0)), put((sx, -0.28, 0.95)), 0.014, C['steel'], sides=3, caps=False)
            it.tube(put((sx, -0.24, 0)), put((sx, 0.24, 0.6)), 0.014, C['steel'], sides=3, caps=False)
    it.box((1.3, 0.1, 0.19), (0.62, 0.38, 0.36), C['barn'])
    it.box((1.3, 0.1, 0.4), (0.66, 0.42, 0.07), C['cream'])
    return it


def supper(name, seed):
    """The long table: a checked cloth, benches, plates, pies, and people sat down to it whatever the dust is doing."""
    it = Item(name, seed)
    rng = it.rng
    L = 5.6
    squares = 14
    for k in range(squares):
        for j in range(2):
            it.box((-L / 2 + L * (k + 0.5) / squares, (j - 0.5) * 0.42, 0.77), (L / squares, 0.42, 0.03), C['cream'] if (k + j) % 2 else C['red'])
    for sd in (-1, 1):
        it.box((0, sd * 0.43, 0.64), (L, 0.012, 0.24), shade(C['cream'], 0.92))
        it.box((0, sd * 0.88, 0.43), (L, 0.28, 0.05), C['woodPale'])
        for x in (-2.3, 0, 2.3):
            it.box((x, sd * 0.88, 0.2), (0.06, 0.24, 0.42), C['wood'])
    for x in (-2.4, 2.4):
        it.box((x, 0, 0.37), (0.08, 0.7, 0.74), C['wood'])
    for k in range(7):
        x = -2.4 + k * 0.8
        it.tube((x, rng.uniform(-0.2, 0.2), 0.785), (x, 0, 0.84), 0.13, C['tin'] if k % 3 else C['bale'], sides=7, r2=0.11)
    coats = ('navy', 'mustard', 'teal', 'plum', 'moss2', 'red')
    hats = (None, 'khaki', 'barn', None, 'cream', 'navy')
    # Sat along the far bench, faces to the road, with gaps to show the cloth; two with their backs to it, turned to look.
    for k, x in enumerate((-2.2, -1.3, -0.35, 0.8, 1.6, 2.35)):
        person(it, C[coats[k]], C['denim'], C[SKINS[k % 4]], hat=C[hats[k]] if hats[k] else None,
               pose=('mug', 'wave', 'mug', 'cheer', 'mug', 'stand')[k], at=(x, -0.86), sit=0.46)
    return it


def smoker(name, seed):
    """An oil-drum barbecue on legs, its lid up."""
    it = Item(name, seed)
    it.tube((-0.55, 0, 0.8), (0.55, 0, 0.8), 0.3, C['graphite'], sides=8)
    it.box((0, 0, 0.98), (1.0, 0.5, 0.03), C['steel'])
    it.box((0, -0.32, 1.25), (1.05, 0.06, 0.5), C['graphite'], rot=Matrix.Rotation(-0.3, 3, 'X'))
    for sx in (-0.45, 0.45):
        for sy in (-0.2, 0.2):
            it.tube((sx, sy, 0), (sx, sy * 0.8, 0.6), 0.025, C['steelDark'], sides=3, caps=False)
    it.tube((0.4, -0.1, 1.05), (0.4, -0.1, 1.75), 0.06, C['graphite'], sides=6)
    for k in range(4):
        it.blob((-0.3 + k * 0.2, 0.05, 1.02), (0.08, 0.06, 0.04), C['charBrown'], jitter=0.1)
    return it


def campfire(name, seed):
    it = Item(name, seed)
    rng = it.rng
    for k in range(8):
        a = TAU * k / 8
        it.blob((0.42 * math.cos(a), 0.42 * math.sin(a), 0.06), (0.12, 0.1, 0.1), shade(C['granite'], rng.uniform(0.8, 1.1)), jitter=0.2)
    for k in range(4):
        a = TAU * k / 4 + 0.3
        it.tube((0.3 * math.cos(a), 0.3 * math.sin(a), 0.03), (0.02, 0.0, 0.4), 0.045, C['charBrown'], sides=4)
    # Two sawn rounds to sit on.
    for x in (-1.1, 1.05):
        it.tube((x, -0.3, 0), (x, -0.3, 0.4), 0.2, lambda co, n: C['logEnd'] if n.z > 0.7 else C['log'], sides=7)
    return it


def campfire_glow(name, seed):
    it = Item(name, seed)
    rng = it.rng
    for k in range(5):
        a = TAU * k / 5
        r = 0.0 if k == 0 else 0.13
        h = 0.85 if k == 0 else rng.uniform(0.4, 0.62)
        it.loft([((r * math.cos(a), r * math.sin(a), 0.06), 0.1, C['flame']), ((r * 1.2 * math.cos(a), r * 1.2 * math.sin(a), 0.06 + h * 0.35), 0.12, C['flameHot']),
                 ((r * 0.6 * math.cos(a), r * 0.6 * math.sin(a), h), 0.008, C['flame'])], C['flame'], cap=False)
    return it


def tape(name, seed):
    """Four metres of pink tape between stakes: everyone stands behind it."""
    it = Item(name, seed)
    for x in (-2.0, 0.0):
        it.tube((x, 0, 0), (x, 0, 1.1), 0.025, C['woodPale'], sides=4)
    for x in (-2.0, 0.0):
        it.poly([(x, 0, 0.98), (x + 1, 0, 0.92), (x + 1, 0, 0.99), (x, 0, 1.05)], C['magenta'], both=True)
        it.poly([(x + 1, 0, 0.92), (x + 2, 0, 0.98), (x + 2, 0, 1.05), (x + 1, 0, 0.99)], C['magenta'], both=True)
    return it


def canoe(name, seed):
    """A cedar canoe keel-up on two trestles."""
    it = Item(name, seed)
    pts = []
    for k in range(9):
        u = k / 8 * 2 - 1
        w = 0.42 * (1 - u * u) ** 0.6
        z = 0.75 + 0.18 * u * u
        pts += [(u * 2.4, -w, z), (u * 2.4, w, z), (u * 2.4, 0, z + 0.36 * (1 - 0.6 * u * u))]
    it.hull(pts, C['barn'], smooth=False)
    for x in (-1.3, 1.3):
        it.box((x, 0, 0.72), (0.08, 1.1, 0.08), C['woodPale'])
        for y in (-0.45, 0.45):
            it.tube((x - 0.25, y, 0), (x, y, 0.72), 0.03, C['woodPale'], sides=3, caps=False)
            it.tube((x + 0.25, y, 0), (x, y, 0.72), 0.03, C['woodPale'], sides=3, caps=False)
    return it


# --- The fall fair ------------------------------------------------------------------------

def grandstand(name, seed):
    """A timber grandstand with a tin roof and a full house, facing the road."""
    it = Item(name, seed)
    rng = it.rng
    L, rows = 13.0, 5
    for r in range(rows):
        y, z = -r * 0.95, 0.75 + r * 0.5
        it.box((0, y, z / 2), (L, 0.95, z), shade(C['wood'], 0.8 + 0.04 * r))
        it.box((0, y - 0.2, z + 0.2), (L, 0.32, 0.4), C['woodPale'])
        # A full row, in simple shapes: a coat and a head each.
        n = 13
        for k in range(n):
            if rng.random() < 0.14:
                continue
            x = -L / 2 + L * (k + 0.5) / n + rng.uniform(-0.12, 0.12)
            up = 0.22 if rng.random() < 0.25 else 0.0
            c = C[rng.choice(('navy', 'mustard', 'teal', 'plum', 'moss2', 'red', 'cream', 'denim', 'khaki', 'sky'))]
            zz = z + 0.4 + up
            it.hull([(x + sx * 0.2, y - 0.2 + sy * 0.13, zz) for sx in (-1, 1) for sy in (-1, 1)]
                    + [(x + sx * 0.21, y - 0.2 + sy * 0.1, zz + 0.5) for sx in (-1, 1) for sy in (-1, 1)], c)
            it.box((x, y - 0.18, zz + 0.64), (0.19, 0.2, 0.24), C[SKINS[rng.randrange(4)]])
            if rng.random() < 0.5:
                it.box((x, y - 0.18, zz + 0.77), (0.23, 0.25, 0.08), C[rng.choice(('barn', 'khaki', 'cream', 'navy'))])
            if up:
                for sd in (-1, 1):
                    it.tube((x + sd * 0.2, y - 0.2, zz + 0.45), (x + sd * 0.3, y - 0.1, zz + 1.0), 0.05, c, sides=3)
    for x in (-L / 2 + 0.1, -L / 6, L / 6, L / 2 - 0.1):
        it.box((x, -4.5, 3.1), (0.18, 0.18, 6.2), C['cream'])
        it.box((x, 0.35, 2.75), (0.14, 0.14, 5.5), C['cream'])
    it.hull([(sx * (L / 2 + 0.4), y, z) for sx in (-1, 1) for y, z in ((0.9, 5.45), (0.9, 5.6), (-5.0, 6.2), (-5.0, 6.35))], C['tinDark'])
    it.box((0, 0.92, 5.4), (L + 0.8, 0.06, 0.45), C['barn'])
    it.box((0, 0.55, 0.55), (L, 0.06, 0.9), C['cream'])
    return it


def fair_tent(name, seed):
    """A striped marquee with a flag on each peak."""
    it = Item(name, seed)
    r, h = 3.4, 2.3
    n = 12
    for cx in (-3.2, 3.2):
        for k in range(n):
            a0, a1 = TAU * k / n, TAU * (k + 1) / n
            c = C['red'] if k % 2 else C['cream']
            p0 = (cx + r * math.cos(a0), r * math.sin(a0), h)
            p1 = (cx + r * math.cos(a1), r * math.sin(a1), h)
            it.poly([p0, p1, (cx, 0, h + 2.3)], c, both=True)
            it.poly([(p0[0], p0[1], 0), (p1[0], p1[1], 0), p1, p0], shade(c, 0.92), both=True)
        it.tube((cx, 0, h + 2.2), (cx, 0, h + 3.4), 0.03, C['steel'], sides=4)
        it.poly([(cx, 0, h + 3.4), (cx + 0.8, 0.05, h + 3.15), (cx, 0, h + 2.9)], C['mustard'], both=True)
    it.box((0, 3.1, 1.0), (1.6, 0.1, 2.0), C['graphite'])
    return it


def ferris(name, seed):
    """A small travelling Ferris wheel, side-on to the road."""
    it = Item(name, seed)
    hub, r, n = 7.2, 6.0, 12
    for y in (-0.7, 0.7):
        for k in range(n):
            a0, a1 = TAU * k / n, TAU * (k + 1) / n
            p0 = (r * math.cos(a0), y, hub + r * math.sin(a0))
            p1 = (r * math.cos(a1), y, hub + r * math.sin(a1))
            it.tube(p0, p1, 0.06, C['cream'], sides=4, caps=False)
            it.tube((0, y, hub), p0, 0.035, C['tin'], sides=3, caps=False)
        for sx in (-1, 1):
            it.tube((sx * 3.0, y * 1.8, 0), (0, y, hub), 0.13, C['barn'], sides=4, caps=False)
    it.tube((0, -1.0, hub), (0, 1.0, hub), 0.3, C['mustard'], sides=8)
    for k in range(n):
        a = TAU * k / n
        x, z = r * math.cos(a), hub + r * math.sin(a)
        c = C[('red', 'teal', 'mustard', 'sky')[k % 4]]
        it.box((x, 0, z - 0.75), (1.0, 1.1, 0.5), c)
        it.box((x, -0.0, z + 0.02), (1.15, 1.25, 0.08), c)
        for sx in (-0.45, 0.45):
            it.tube((x + sx, 0.5, z - 0.6), (x + sx * 0.4, 0.5, z), 0.02, C['steel'], sides=3, caps=False)
    it.box((0, 0, 0.12), (7.0, 3.2, 0.24), C['woodGrey'])
    return it


def ferris_glow(name, seed):
    """The bulbs round the rim."""
    it = Item(name, seed)
    for k in range(24):
        a = TAU * k / 24
        for y in (-0.8, 0.8):
            it.box((6.0 * math.cos(a), y, 7.2 + 6.0 * math.sin(a)), (0.16, 0.08, 0.16), C['glow'])
    return it


def booth(name, seed):
    """A fair booth: a striped awning over a counter with jars and pies."""
    it = Item(name, seed)
    it.box((0, -0.9, 1.3), (3.0, 0.08, 2.6), C['wood'])
    for sd in (-1, 1):
        it.box((sd * 1.5, -0.2, 1.3), (0.08, 1.4, 2.6), C['wood'])
    it.box((0, 0.55, 0.55), (3.1, 0.12, 1.1), C['teal'])
    it.box((0, 0.5, 1.12), (3.2, 0.6, 0.06), C['woodPale'])
    for k in range(8):
        x = -1.7 + k * 0.425
        c = C['cream'] if k % 2 else C['teal']
        it.poly([(x, -0.95, 2.75), (x + 0.425, -0.95, 2.75), (x + 0.425, 1.2, 2.2), (x, 1.2, 2.2)], c, both=True)
    for k in range(5):
        it.tube((-1.1 + k * 0.5, 0.5, 1.15), (-1.1 + k * 0.5, 0.5, 1.32), 0.12, (C['mustard'], C['plum'], C['cream'])[k % 3], sides=6)
    return it


def bunting(name, seed):
    """Eight metres of bunting between two poles."""
    it = Item(name, seed)
    for x in (-4, 4):
        it.tube((x, 0, 0), (x, 0, 3.6), 0.04, C['cream'], sides=4)
    n = 14
    z = lambda u: 3.5 - 0.7 * 4 * u * (1 - u)  # noqa: E731
    for k in range(n):
        u0, u1 = k / n, (k + 1) / n
        x0, x1 = -4 + 8 * u0, -4 + 8 * u1
        it.tube((x0, 0, z(u0)), (x1, 0, z(u1)), 0.01, C['cream'], sides=3, caps=False)
        c = C[('red', 'cream', 'mustard', 'teal')[k % 4]]
        it.poly([(x0 + 0.06, 0, z(u0)), (x1 - 0.06, 0, z(u1)), ((x0 + x1) / 2, 0.03, (z(u0) + z(u1)) / 2 - 0.42)], c, both=True)
    return it


# --- Everything ---------------------------------------------------------------------------

def build_all():
    items = [burnt('Burnt_A', 1, 7.5, 7), burnt('Burnt_B', 2, 5.2, 4)]
    far = Item('Burnt_Far', 1)
    for x, y, h in ((0, 0, 7.5), (1.7, 0.8, 5.4), (-1.3, 1.2, 6.2)):
        far.tube((x, y, 0), (x + 0.2, y, h), 0.13, C['char'], sides=3, r2=0.03, caps=False)
    items.append(far)
    larch = {'summer': dict(spruce='#7E9A58', spruceTip='#A3B870', spruceDark='#55703F'), 'gold': dict(spruce='#C9962F', spruceTip='#E6BE55', spruceDark='#9A6E22')}
    for tag, palette in (('', larch['summer']), ('_Gold', larch['gold'])):
        with colours(**palette):
            items.append(kit.spruce('Tamarack' + tag, 11, 8.0, 1.35, 9, ragged=0.5))
            items.append(kit.spruce('Tamarack_Far' + tag, 12, 8.0, 1.6, 4, far=True, ragged=0.4))
    with colours(pine='#5C7046', pineTip='#7F9159', spruceDark='#38452C'):
        items += [kit.pine('Jackpine_A', 21, 7.5), kit.pine('Jackpine_B', 22, 9.5)]
    with colours(birch='#C9C8B4', leaf='#93A05A', leafTip='#BBC277', leafDark='#6B7A42'):
        items.append(kit.birch('Poplar', 31, 9.0))
        items.append(far_leaf('Poplar_Far', 32, 8.5, 2.0, C['leaf'], C['leafTip'], C['leafDark']))
    items.append(far_leaf('Jackpine_Far', 34, 8.0, 1.9, rgb('#5C7046'), rgb('#7F9159'), rgb('#38452C')))
    items.append(far_leaf('Birch_Gold_Far', 33, 8.5, 1.9, C['gold'], C['goldTip'], C['goldDark']))
    items += [
        kit.spruce('Stunt', 41, 1.9, 0.5, 5, club=True, ragged=0.5),
        kit.spruce('Stunt_Snow', 41, 1.9, 0.5, 5, club=True, ragged=0.5, snow=True),
        outcrop('Outcrop_A', 1, (6.5, 4.2, 3.2)),
        outcrop('Outcrop_B', 2, (4.0, 3.2, 2.1)),
        outcrop('Outcrop_Snow', 3, (5.2, 3.8, 2.6), snow=True),
        kit.grass('Grass_Gold_A', 1, 8, 0.62, 0.36, rgb('#A58A4C'), rgb('#E2C983')),
        kit.grass('Grass_Gold_B', 2, 7, 0.4, 0.3, rgb('#8F8350'), rgb('#CDB673')),
        kit.shrub('Shrub_Red', 1, 0.75, rgb('#8E3A2C'), rgb('#C2613A'), rgb('#4E2A22'), clumps=4),
        kit.shrub('Shrub_Lush', 1, 1.0, rgb('#5E8A45'), rgb('#8FB45F'), rgb('#3E5F33')),
        snow_lump('Drift', 1, 6.5, 2.6, 0.7),
        snow_lump('Sastrugi', 2, 2.4, 0.8, 0.2, steep=0.8),
        snow_bank('SnowBank', 1),
        ice_ridge('IceRidge', 1),
        ice_marker('IceMarker', 1),
        ice_hut('IceHut_A', 1, 'A'), ice_hut_glow('Glow_IceHut_A', 1, 'A'),
        ice_hut('IceHut_B', 2, 'B'), ice_hut_glow('Glow_IceHut_B', 2, 'B'),
        cabin('Cabin', 1, False), cabin_glow('Glow_Cabin', 1),
        cabin('Cabin_Snow', 1, True), cabin_glow('Glow_Cabin_Snow', 1),
        fence('Fence', 1), snow_fence('SnowFence', 1),
        log_deck('LogDeck', 1), slash('Slash', 1),
        grain_bin('GrainBin', 1), windpump('Windpump', 1), barn('Barn', 1),
        heap('SpoilHeap', 1, 10.0, 6.0, C['spoil'], C['spoilDark'], C['ochre'], n=18),
        heap('GravelPile', 2, 4.2, 2.9, C['gravel'], C['gravelDark'], C['canvas']),
        headframe('Headframe', 1), haul_truck('HaulTruck', 1), conveyor('Conveyor', 1), digger('Digger', 1),
        grandstand('Grandstand', 1), fair_tent('FairTent', 1), ferris('FerrisWheel', 1), ferris_glow('Glow_FerrisWheel', 1),
        booth('Booth', 1), bunting('Bunting', 1),
        one_person('Fan_1', 1, coat=C['red'], legs=C['denim'], skin=C['skinA'], hat=C['cream'], pose='cheer'),
        one_person('Fan_2', 2, coat=C['teal'], legs=C['khaki'], skin=C['skinC'], pose='wave'),
        one_person('Fan_3', 3, coat=C['mustard'], legs=C['black'], skin=C['skinB'], hat=C['navy'], pose='pockets'),
        one_person('Fan_4', 4, coat=C['plum'], legs=C['denim'], skin=C['skinD'], pose='mug', hair='goldDark'),
        one_person('Fan_5', 5, coat=C['sky'], legs=C['denim'], skin=C['skinB'], hat=C['barn'], pose='cheer', size=0.68),
        one_person('Fan_6', 6, coat=C['moss2'], legs=C['khaki'], skin=C['skinA'], hat=C['khaki'], pose='stand'),
        one_person('Fan_Snow_1', 1, coat=C['red'], legs=C['black'], skin=C['skinA'], hat=C['navy'], pose='wave', winter=True),
        one_person('Fan_Snow_2', 2, coat=C['teal'], legs=C['navy'], skin=C['skinC'], hat=C['mustard'], pose='pockets', winter=True),
        one_person('Fan_Snow_3', 3, coat=C['mustard'], legs=C['black'], skin=C['skinB'], hat=C['barn'], pose='cheer', winter=True, size=0.72),
        one_person('Fan_Snow_4', 4, coat=C['navy'], legs=C['khaki'], skin=C['skinD'], hat=C['red'], pose='mug', winter=True),
        marshal('Marshal', 1, False), marshal('Marshal_Snow', 1, True), photographer('Camera', 1),
        parked('Pickup', 1, 'pickup', 'teal'), parked('Wagon', 2, 'wagon', 'khaki'), camper('Camper', 1), sled('Sled', 1),
        tent('Tent_A', 1, 'mustard'), tent('Tent_B', 2, 'moss2'), canopy('Canopy', 1, 'cream'), canopy('Canopy_Post', 2, 'vest'),
        chairs('Chairs', 1), supper('Supper', 1), smoker('Smoker', 1),
        campfire('Campfire', 1), campfire_glow('Glow_Campfire', 1), tape('Tape', 1), canoe('Canoe', 1),
    ]
    return items


if __name__ == '__main__':
    kit.export(build_all(), 'raidside')
