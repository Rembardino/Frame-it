"""Contact sheet of rendered frames on a checker or plain background: python sheet.py <folder> <out.jpg> [a,b,c] [cell width] [bg hex]"""
import glob, os, sys
import cv2
import numpy as np

folder, out = sys.argv[1:3]
files = {int(os.path.basename(p)[:4]): p for p in glob.glob(folder + '/[0-9]*.*')}
pick = [int(x) for x in sys.argv[3].split(',')] if len(sys.argv) > 3 and sys.argv[3] else sorted(files)
cw = int(sys.argv[4]) if len(sys.argv) > 4 else 270
bg = sys.argv[5] if len(sys.argv) > 5 else '3a6b45'
bg = np.array([int(bg[i:i + 2], 16) for i in (4, 2, 0)], np.float32)
cells = []
for f in pick:
    im = cv2.imread(files[f], cv2.IMREAD_UNCHANGED).astype(np.float32)
    a = im[..., 3:] / 255
    im = cv2.resize(im[..., :3] * a + bg * (1 - a), (cw, cw * im.shape[0] // im.shape[1]), interpolation=cv2.INTER_AREA)
    cv2.putText(im, str(f), (6, 22), 0, 0.6, (255, 255, 255), 1, cv2.LINE_AA)
    cells.append(cv2.copyMakeBorder(im, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=(255, 255, 255)))
cols = min(len(cells), max(1, 1900 // (cw + 2)))
while len(cells) % cols:
    cells.append(np.zeros_like(cells[0]))
cv2.imwrite(out, np.vstack([np.hstack(cells[i:i + cols]) for i in range(0, len(cells), cols)]).astype(np.uint8), [1, 90])
