import pytest

from app import crud, mailer, models
from conftest import PASSWORD, login, make_user


def names(sent_emails):
    return [name for name, _ in sent_emails]


def test_adding_a_parent_sends_them_a_verification_link_and_they_must_confirm(client, family, sent_emails):
    body = {"full_name": "Dad", "email": "dad@example.com", "username": "dad", "password": PASSWORD}
    response = client.post("/api/parent/parents", json=body, headers=family["parent_h"])

    assert response.status_code == 200, response.text
    assert response.json()["email_verified"] is False and response.json()["family_id"] == family["family_id"]
    assert "send_verification" in names(sent_emails)
    assert client.post("/api/token", data={"username": "dad", "password": PASSWORD}).status_code == 403


def test_a_new_parent_needs_an_email_nobody_else_uses(client, family):
    body = {"full_name": "Dup", "email": "parent@example.com", "password": PASSWORD}
    assert client.post("/api/parent/parents", json=body, headers=family["parent_h"]).status_code == 400


def test_only_parents_add_parents_and_kids_cannot_manage_members(client, family):
    body = {"full_name": "Dad", "email": "dad@example.com", "password": PASSWORD}
    assert client.post("/api/parent/parents", json=body, headers=family["kid_h"][0]).status_code == 403
    assert client.put(f"/api/parent/members/{family['kids'][1]}", json={"full_name": "x"}, headers=family["kid_h"][0]).status_code == 403
    assert client.delete(f"/api/parent/members/{family['kids'][1]}", headers=family["kid_h"][0]).status_code == 403


def test_a_parent_edits_a_kid_and_only_a_new_email_needs_confirming(client, family, sent_emails):
    ann = family["kids"][0]
    renamed = client.put(f"/api/parent/members/{ann}", json={"full_name": "Annie", "avatar": "🦄"}, headers=family["parent_h"])
    assert renamed.json()["full_name"] == "Annie" and renamed.json()["email_verified"] is True
    assert "send_verification" not in names(sent_emails)

    response = client.put(f"/api/parent/members/{ann}", json={"email": "annie@example.com"}, headers=family["parent_h"])

    assert response.status_code == 200, response.text
    assert response.json()["email"] == "annie@example.com" and response.json()["email_verified"] is False
    assert [(name, args[0]) for name, args in sent_emails] == [("send_verification", "annie@example.com")]


def test_changing_a_parents_email_asks_them_to_confirm_it_again(client, family, db, sent_emails):
    other = make_user(db, "dad", models.UserRole.parent, family_id=family["family_id"])
    sent_emails.clear()

    response = client.put(f"/api/parent/members/{other.id}", json={"email": "newdad@example.com"}, headers=family["parent_h"])

    assert response.json()["email"] == "newdad@example.com" and response.json()["email_verified"] is False
    assert names(sent_emails) == ["send_verification"]
    assert sent_emails[0][1][0] == "newdad@example.com"


def test_a_parent_changes_their_own_email_and_it_must_be_confirmed(client, family, sent_emails):
    response = client.put("/api/me/profile", json={"email": "mom-new@example.com", "username": "mom2"}, headers=family["parent_h"])

    assert response.status_code == 200, response.text
    assert response.json()["email"] == "mom-new@example.com" and response.json()["username"] == "mom2"
    assert response.json()["email_verified"] is False
    assert names(sent_emails) == ["send_verification"]


def test_saving_the_same_email_or_leaving_it_blank_does_not_unverify(client, family, sent_emails):
    same = client.put("/api/me/profile", json={"email": "parent@example.com"}, headers=family["parent_h"]).json()
    blank = client.put("/api/me/profile", json={"email": None, "username": None}, headers=family["parent_h"]).json()

    assert same["email_verified"] is True and blank["email"] == "parent@example.com" and blank["username"] == "parent"
    assert "send_verification" not in names(sent_emails)


def test_profile_and_member_changes_refuse_a_taken_email_or_username(client, family, db):
    make_user(db, "taken", models.UserRole.parent)
    assert client.put("/api/me/profile", json={"username": "taken"}, headers=family["parent_h"]).status_code == 400
    assert client.put("/api/me/profile", json={"email": "taken@example.com"}, headers=family["parent_h"]).status_code == 400
    assert client.put(f"/api/parent/members/{family['kids'][0]}", json={"email": "taken@example.com"}, headers=family["parent_h"]).status_code == 400


def test_removing_a_member_needs_a_parent_in_the_same_family(client, family, db):
    stranger = make_user(db, "stranger", models.UserRole.child)
    assert client.delete(f"/api/parent/members/{family['kids'][0]}", headers=family["parent_h"]).json() == {"message": "Family member removed."}
    assert client.delete(f"/api/parent/members/{stranger.id}", headers=family["parent_h"]).status_code == 404
    assert client.delete(f"/api/parent/members/{family['parent']}", headers=family["parent_h"]).status_code == 404
    assert client.put(f"/api/parent/members/{family['parent']}", json={"full_name": "x"}, headers=family["parent_h"]).status_code == 404


def test_admins_are_not_family_members_to_manage(client, family, db):
    admin = make_user(db, "boss", models.UserRole.admin)
    assert client.delete(f"/api/parent/members/{admin.id}", headers=family["parent_h"]).status_code == 404
    assert client.get("/api/family", headers=login(client, "boss")).status_code == 403


# ---------------------------------------------------------------- a parent resets a kid's password


def reset_kid_password(client, headers, member_id, password="a-brand-new-one"):
    return client.put(f"/api/parent/members/{member_id}/password", json={"password": password}, headers=headers)


def test_a_parent_resets_a_kids_password_and_the_kid_can_sign_in_with_it(client, family):
    ann = family["kids"][0]

    response = reset_kid_password(client, family["parent_h"], ann)

    assert (response.status_code, set(response.json())) == (200, {"message"})
    assert client.post("/api/token", data={"username": "ann", "password": PASSWORD}).status_code == 401
    assert client.post("/api/token", data={"username": "ann", "password": "a-brand-new-one"}).status_code == 200


def test_resetting_a_kids_password_signs_them_out_everywhere_else(client, family):
    assert client.get("/api/me", headers=family["kid_h"][0]).status_code == 200

    reset_kid_password(client, family["parent_h"], family["kids"][0])

    assert client.get("/api/me", headers=family["kid_h"][0]).status_code == 401
    assert client.get("/api/me", headers=family["kid_h"][1]).status_code == 200  # other kids and the parent keep their sessions
    assert client.get("/api/me", headers=family["parent_h"]).status_code == 200


def test_it_works_for_a_kid_without_an_email_and_for_one_with_an_email(client, db, family):
    no_email = crud.add_user(db, email=None, username="tom", full_name="Tom", password=PASSWORD, role=models.UserRole.child, family_id=family["family_id"])
    with_email = family["kids"][1]

    assert reset_kid_password(client, family["parent_h"], no_email.id).status_code == 200
    assert reset_kid_password(client, family["parent_h"], with_email).status_code == 200
    assert client.post("/api/token", data={"username": "tom", "password": "a-brand-new-one"}).status_code == 200
    assert client.post("/api/token", data={"username": "ben@example.com", "password": "a-brand-new-one"}).status_code == 200


@pytest.mark.parametrize("password", ["short", "1234567", ""])
def test_the_new_password_needs_at_least_eight_characters(client, family, password):
    assert reset_kid_password(client, family["parent_h"], family["kids"][0], password).status_code == 422
    assert client.post("/api/token", data={"username": "ann", "password": PASSWORD}).status_code == 200


def test_a_password_over_128_characters_is_a_422(client, family):
    assert reset_kid_password(client, family["parent_h"], family["kids"][0], "x" * 129).status_code == 422


def test_a_parent_cannot_reset_a_kid_of_another_family(client, db, family):
    make_user(db, "dad", models.UserRole.parent)

    assert reset_kid_password(client, login(client, "dad"), family["kids"][0]).status_code == 404
    assert reset_kid_password(client, family["parent_h"], 99999).status_code == 404
    assert client.post("/api/token", data={"username": "ann", "password": PASSWORD}).status_code == 200


def test_another_parent_or_an_admin_cannot_be_reset_this_way(client, db, family):
    mum = make_user(db, "mum", models.UserRole.parent, family_id=family["family_id"])
    admin = make_user(db, "boss", models.UserRole.admin)

    assert reset_kid_password(client, family["parent_h"], mum.id).status_code == 400
    assert reset_kid_password(client, family["parent_h"], family["parent"]).status_code == 404
    assert reset_kid_password(client, family["parent_h"], admin.id).status_code == 404
    assert client.post("/api/token", data={"username": "mum", "password": PASSWORD}).status_code == 200


def test_a_kid_cannot_reset_passwords(client, family):
    assert reset_kid_password(client, family["kid_h"][0], family["kids"][1]).status_code == 403
    assert reset_kid_password(client, family["kid_h"][0], family["kids"][0]).status_code == 403
    assert client.put(f"/api/parent/members/{family['kids'][1]}/password", json={"password": "a-brand-new-one"}).status_code == 401
    assert client.post("/api/token", data={"username": "ben", "password": PASSWORD}).status_code == 200
