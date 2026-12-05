import io

from PIL import Image, ImageOps
from pillow_heif import register_heif_opener

register_heif_opener()  # lets Image.open read HEIC and HEIF

MAX_UPLOAD_BYTES = 25 * 1024 * 1024
MAX_SIDE = 1024
JPEG_QUALITY = 85


def to_jpeg(data: bytes) -> bytes:
    """Decode any picture Pillow can read (including HEIC), turn it upright, shrink it and return JPEG bytes.

    Raises ValueError when the bytes are not a picture, or one too large to decode safely.
    """
    try:
        with Image.open(io.BytesIO(data)) as image:
            # Pillow only warns between one and two times MAX_IMAGE_PIXELS and raises above that. Refuse both.
            if image.width * image.height > Image.MAX_IMAGE_PIXELS:
                raise ValueError("too many pixels")
            picture = ImageOps.exif_transpose(image)
            picture.thumbnail((MAX_SIDE, MAX_SIDE))
            out = io.BytesIO()
            picture.convert("RGB").save(out, format="JPEG", quality=JPEG_QUALITY)
    except Exception as error:  # a damaged or unknown file can fail in many ways inside the decoders
        raise ValueError("unreadable picture") from error
    return out.getvalue()
