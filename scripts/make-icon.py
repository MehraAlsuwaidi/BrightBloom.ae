"""Header icon and favicon from the rose artwork (pink on a transparent background)."""
from PIL import Image, ImageDraw

alpha = Image.open('public/assets/rose.webp').convert('RGBA').getchannel('A')
box = alpha.point(lambda v: 255 if v > 128 else 0).getbbox()
PINK, WINE = (245, 182, 193), (98, 28, 51)

def art(color, size):
    side = max(box[2] - box[0], box[3] - box[1])
    mask = Image.new('L', (side, side))
    crop = alpha.crop(box)
    mask.paste(crop, ((side - crop.width) // 2, (side - crop.height) // 2))
    out = Image.new('RGBA', (side, side), color + (0,))
    out.putalpha(mask)
    return out.resize((size, size), Image.LANCZOS)

def badge(size):
    """The pink rose on a wine circle, so it stays clear on the pale header."""
    big = size * 4
    im = Image.new('RGBA', (big, big))
    ImageDraw.Draw(im).ellipse((0, 0, big - 1, big - 1), fill=WINE + (255,))
    rose = art(PINK, int(big * .82))
    im.alpha_composite(rose, ((big - rose.width) // 2, (big - rose.height) // 2))
    return im.resize((size, size), Image.LANCZOS)

badge(160).save('public/assets/rose-badge.png')
badge(180).save('public/assets/icon.png')
