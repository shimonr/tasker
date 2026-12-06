import io
import threading

from PIL import Image, ImageOps
from pillow_heif import register_heif_opener

register_heif_opener()  # lets Image.open read HEIC and HEIF

MAX_UPLOAD_BYTES = 25 * 1024 * 1024
MAX_SIDE = 1024
JPEG_QUALITY = 85
# A picture is decoded in full before it is shrunk, so the pixel count (not the file size) sets the memory it needs.
Image.MAX_IMAGE_PIXELS = 40_000_000
# Only the formats phones and browsers produce. Every other decoder Pillow knows stays out of reach.
FORMATS = ["JPEG", "PNG", "WEBP", "HEIF"]
# Decoding is heavy: at most two at the same time, and a third caller is turned away at once instead of queueing.
_slots = threading.BoundedSemaphore(2)


class ConverterBusy(Exception):
    """Two pictures are already being converted."""


def to_jpeg(data: bytes) -> bytes:
    """Decode a JPEG, PNG, WebP or HEIC picture, turn it upright, shrink it and return JPEG bytes.

    Raises ValueError when the bytes are not such a picture, or one too large to decode safely,
    and ConverterBusy when the converter is already working on two pictures.
    """
    if not _slots.acquire(blocking=False):
        raise ConverterBusy
    try:
        with Image.open(io.BytesIO(data), formats=FORMATS) as image:
            # Pillow only warns between one and two times MAX_IMAGE_PIXELS and raises above that. Refuse both.
            if image.width * image.height > Image.MAX_IMAGE_PIXELS:
                raise ValueError("too many pixels")
            picture = ImageOps.exif_transpose(image)
            picture.thumbnail((MAX_SIDE, MAX_SIDE))
            out = io.BytesIO()
            picture.convert("RGB").save(out, format="JPEG", quality=JPEG_QUALITY)
    except Exception as error:  # a damaged or unknown file can fail in many ways inside the decoders
        raise ValueError("unreadable picture") from error
    finally:
        _slots.release()
    return out.getvalue()
