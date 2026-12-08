#!/bin/sh
# Renders the sharing image and icons from social.html and icon.html with
# headless Chrome, then builds favicon.ico. Needs Google Chrome and Python 3
# with Pillow. Run from anywhere; writes into public/.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
public="$here/../../public"
chrome=${CHROME:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

shot() { # url width height out
    "$chrome" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
        --default-background-color=00000000 --virtual-time-budget=4000 \
        --window-size="$2,$3" --screenshot="$4" "$1" >/dev/null 2>&1
}

shot "file://$here/social.html" 1200 630 "$public/images/social.png"
shot "file://$here/icon.html?size=180" 180 180 "$public/apple-touch-icon.png"
for size in 16 32 48; do
    shot "file://$here/icon.html?size=$size" "$size" "$size" "$work/icon-$size.png"
done

python3 - "$work" "$public" <<'PY'
import sys
from PIL import Image
work, public = sys.argv[1], sys.argv[2]
images = [Image.open(f"{work}/icon-{s}.png").convert("RGBA") for s in (16, 32, 48)]
images[2].save(f"{public}/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)], append_images=images[:2])
social = Image.open(f"{public}/images/social.png").convert("RGB")
social.save(f"{public}/images/social.png", optimize=True)
PY
echo "Wrote images/social.png, apple-touch-icon.png and favicon.ico"
