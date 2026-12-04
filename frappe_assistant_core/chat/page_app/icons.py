# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The icon of an installed FAC Page: its initials on a colour fixed for that page.

Without a page's own icon, several installed pages would all show the same logo on a home screen.
"""

import hashlib
import io

from PIL import Image, ImageDraw, ImageFont

# Mid tones that keep white letters at WCAG AA contrast or better.
PALETTE = ("#2563eb", "#7c3aed", "#0f766e", "#b45309", "#15803d", "#be123c", "#4338ca", "#0369a1")

ICON_SIZES = {
    "icon-192.png": (192, False),
    "icon-512.png": (512, False),
    "icon-maskable-512.png": (512, True),
    "apple-touch-icon.png": (180, False),
}

# A maskable icon is cut to a circle by some launchers, so its letters stay well inside the square.
_LETTER_HEIGHT = {False: 0.42, True: 0.32}


def initials(title: str) -> str:
    """The first character that is a letter or digit of the title's first and last words, or "#"."""
    letters = [next((c for c in word if c.isalnum()), "") for word in (title or "").split()]
    letters = [letter.upper() for letter in letters if letter]
    if not letters:
        return "#"
    return letters[0] if len(letters) == 1 else letters[0] + letters[-1]


def icon_colour(name: str) -> str:
    return PALETTE[int(hashlib.sha256(name.encode()).hexdigest(), 16) % len(PALETTE)]


def icon_png(name: str, title: str, size: int, maskable: bool = False) -> bytes:
    image = Image.new("RGB", (size, size), icon_colour(name))
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=round(size * _LETTER_HEIGHT[maskable]))
    draw.text((size / 2, size / 2), initials(title), fill="#ffffff", font=font, anchor="mm")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()
