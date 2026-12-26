"""Extract terrain data for Sailing from the warped board photo.

Usage: python extract.py WARPED_PHOTO MAP_DIR OUT_JSON
Writes heights (16 px per grid square), tree positions and house positions.
"""
import cv2, numpy as np, json, sys, base64
warp, mapdir, out = sys.argv[1:4]
m = json.load(open(mapdir + '/map-geometry.json')); cols, rows = m['grid_cols_px'], m['grid_rows_px']
grid = [l for l in open(mapdir + '/map.txt').read().split()]
R, C, P = 33, 25, 16
w = cv2.imread(warp); lab = cv2.cvtColor(w, cv2.COLOR_BGR2LAB).astype(float); hsv = cv2.cvtColor(w, cv2.COLOR_BGR2HSV)
land = ((np.abs(lab[..., 1] - 130) > 6) | (np.abs(lab[..., 2] - 134.5) > 9)).astype(np.uint8)
tree = ((lab[..., 0] < 120) & (lab[..., 2] > 134)).astype(np.uint8)
roof = ((((hsv[..., 0] < 8) | (hsv[..., 0] > 172)) & (hsv[..., 1] > 120) & (hsv[..., 2] > 140))).astype(np.uint8)
def resample(img):
    o = np.zeros((R * P, C * P), np.float32)
    for r in range(R):
        for c in range(C):
            o[r*P:(r+1)*P, c*P:(c+1)*P] = cv2.resize(img[rows[r]:rows[r+1], cols[c]:cols[c+1]].astype(np.float32), (P, P), interpolation=cv2.INTER_AREA)
    return o
L, T, F = resample(land), resample(tree), resample(roof)
G = np.kron(np.array([[1. if ch == '#' else 0. for ch in row] for row in grid]), np.ones((P, P)))
G = np.minimum(G, cv2.GaussianBlur(G, (0, 0), 2.5) * 2)       # soften square corners slightly, stay inside island cells
M = (cv2.GaussianBlur(L, (0, 0), 1.5) > 0.4).astype(np.float32) * G
M = cv2.morphologyEx(M, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
M = np.maximum(M, cv2.erode(G, np.ones((9, 9), np.uint8)))      # fill gaps where photo detection failed
d = cv2.distanceTransform((M > 0.5).astype(np.uint8), cv2.DIST_L2, 5)
rng = np.random.default_rng(1)
noise = cv2.GaussianBlur(rng.random(M.shape).astype(np.float32), (0, 0), 6); noise = (noise - noise.min()) / np.ptp(noise)
rocky = np.zeros_like(M); rocky[:7 * P] = 1                       # the northern islands are cliffs
h = np.where(M > 0.5, np.minimum(d / 6, 1) ** 0.6 * (0.35 + 0.5 * noise) + rocky * np.minimum(d / 3, 1) * 0.5, 0)
h = cv2.GaussianBlur(h, (0, 0), 1.0)
h8 = np.clip(h / 1.4 * 255, 0, 255).astype(np.uint8)
def points(mask, thr, spacing, maxper):
    pts = []
    for y in range(0, mask.shape[0], spacing):
        for x in range(0, mask.shape[1], spacing):
            if mask[y, x] > thr and M[y, x] > 0.5 and d[y, x] > 2:
                for _ in range(maxper):
                    pts.append([round((x + rng.random() * spacing) / P, 3), round((y + rng.random() * spacing) / P, 3)])
    return pts
trees = points(cv2.GaussianBlur(T, (0, 0), 2), 0.25, 5, 1)
n, lbl, stats, cent = cv2.connectedComponentsWithStats((cv2.GaussianBlur(F, (0, 0), 1) > 0.3).astype(np.uint8))
houses = [[round(cent[i][0] / P, 3), round(cent[i][1] / P, 3), round(float(np.sqrt(stats[i][4])) / P, 3)] for i in range(1, n) if stats[i][4] > 12 and M[int(cent[i][1]), int(cent[i][0])] > 0.5]
json.dump(dict(cols=C, rows=R, res=P, maxHeight=1.4, heights=base64.b64encode(h8.tobytes()).decode(), trees=trees, houses=houses, grid=grid,
               channelGate=[[11, 1], [11, 2]]), open(out, 'w'))
print(len(trees), 'trees', len(houses), 'houses', houses)
