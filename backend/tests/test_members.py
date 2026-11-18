from app import mailer, models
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


def test_a_parent_edits_a_kid_without_re_verifying_anything(client, family, sent_emails):
    ann = family["kids"][0]
    response = client.put(f"/api/parent/members/{ann}", json={"full_name": "Annie", "avatar": "🦄", "email": "annie@example.com"}, headers=family["parent_h"])

    assert response.status_code == 200, response.text
    assert response.json()["full_name"] == "Annie" and response.json()["email"] == "annie@example.com"
    assert response.json()["email_verified"] is True
    assert "send_verification" not in names(sent_emails)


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
