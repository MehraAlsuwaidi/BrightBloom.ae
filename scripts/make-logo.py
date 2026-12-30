"""Cut the pink artwork out of the square logo so it can sit on any background."""
from PIL import Image
src = Image.open('public/assets/logo.webp').convert('RGB')
W, H = src.size
bg = src.getpixel((20, 20))
ink = (239, 192, 196)
d = [ink[i] - bg[i] for i in range(3)]
n = sum(x * x for x in d)
alpha = Image.new('L', src.size)
def a(p):
    t = sum((p[i] - bg[i]) * d[i] for i in range(3)) / n
    t = (t - 0.08) / 0.84
    return int(max(0, min(1, t)) * 255)
alpha.putdata([a(p) for p in src.getdata()])
def save(name, color, box, width):
    im = Image.new('RGBA', src.size, color + (0,))
    im.putalpha(alpha)
    im = im.crop(box)
    im = im.crop(im.getbbox())
    im.thumbnail((width, width))
    im.save('public/assets/' + name)
def f(x0, y0, x1, y1):
    return (int(x0 * W), int(y0 * H), int(x1 * W), int(y1 * H))
save('wordmark-wine.png', bg, f(0, .455, 1, .73), 520)
save('rose-wine.png', bg, f(.3, .24, .7, .47), 160)
save('logo-blush.png', ink, f(0, 0, 1, 1), 720)
icon = Image.new('RGB', (W, H), bg)
icon.paste(Image.new('RGB', src.size, ink), (0, 0), alpha)
icon.crop(f(.27, .16, .73, .62)).resize((180, 180)).save('public/assets/icon.png')
print(bg)
