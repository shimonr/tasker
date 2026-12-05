import io

import pytest
from PIL import Image
from pillow_heif import register_heif_opener

from app import photos

register_heif_opener()

CONVERT = "/api/me/photo/convert"
UNREADABLE = "Couldn't read that picture. Try a different one."


def picture_bytes(fmt: str, size=(64, 32), **options) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, (200, 80, 40)).save(buffer, format=fmt, **options)
    return buffer.getvalue()


def converted(response) -> Image.Image:
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "image/jpeg"
    image = Image.open(io.BytesIO(response.content))
    assert image.format == "JPEG" and image.mode == "RGB"
    return image


def test_a_heic_picture_comes_back_as_a_jpeg(client, family):
    response = client.post(CONVERT, content=picture_bytes("HEIF"), headers=family["kid_h"][0])

    assert converted(response).size == (64, 32)


def test_a_big_picture_is_shrunk_to_1024_on_its_longest_side(client, family):
    response = client.post(CONVERT, content=picture_bytes("PNG", size=(2048, 1024)), headers=family["parent_h"])

    assert converted(response).size == (1024, 512)


def test_a_small_picture_is_not_enlarged(client, family):
    assert converted(client.post(CONVERT, content=picture_bytes("PNG", size=(30, 90)), headers=family["parent_h"])).size == (30, 90)


def test_the_exif_orientation_is_applied(client, family):
    exif = Image.Exif()
    exif[0x0112] = 6  # rotate 90 degrees clockwise to display
    response = client.post(CONVERT, content=picture_bytes("JPEG", size=(80, 40), exif=exif), headers=family["kid_h"][0])

    assert converted(response).size == (40, 80)


def test_a_picture_with_transparency_becomes_a_plain_rgb_jpeg(client, family):
    buffer = io.BytesIO()
    Image.new("RGBA", (20, 20), (0, 0, 0, 0)).save(buffer, format="PNG")

    assert converted(client.post(CONVERT, content=buffer.getvalue(), headers=family["kid_h"][0])).size == (20, 20)


def test_the_content_type_of_the_upload_does_not_matter(client, family):
    headers = {**family["kid_h"][0], "Content-Type": "application/octet-stream"}

    assert converted(client.post(CONVERT, content=picture_bytes("PNG"), headers=headers)).size == (64, 32)


@pytest.mark.parametrize("body", [b"definitely not a picture", b"", picture_bytes("PNG")[:40]])
def test_something_that_is_not_a_readable_picture_is_a_400(client, family, body):
    response = client.post(CONVERT, content=body, headers=family["kid_h"][0])

    assert response.status_code == 400
    assert response.json()["detail"] == UNREADABLE


def test_a_decompression_bomb_is_a_400_not_a_crash(client, family, monkeypatch):
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 1000)

    # Over the limit but under twice the limit, then over twice the limit.
    for size in ((40, 30), (100, 100)):
        response = client.post(CONVERT, content=picture_bytes("PNG", size=size), headers=family["kid_h"][0])
        assert (response.status_code, response.json()["detail"]) == (400, UNREADABLE)


def test_the_picture_size_limit_is_checked_before_anything_is_decoded(client, family, monkeypatch):
    monkeypatch.setattr(photos, "MAX_UPLOAD_BYTES", 100)
    headers = family["kid_h"][0]

    assert client.post(CONVERT, content=b"x" * 100, headers=headers).status_code == 400  # at the limit: read, but not a picture
    assert client.post(CONVERT, content=b"x" * 101, headers=headers).status_code == 413


def test_a_body_over_25_megabytes_is_a_413(client, family):
    assert photos.MAX_UPLOAD_BYTES == 25 * 1024 * 1024

    response = client.post(CONVERT, content=b"x" * (photos.MAX_UPLOAD_BYTES + 1), headers=family["kid_h"][0])

    assert response.status_code == 413


def test_converting_needs_sign_in(client):
    assert client.post(CONVERT, content=picture_bytes("PNG")).status_code == 401
