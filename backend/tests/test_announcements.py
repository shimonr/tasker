from app import models
from conftest import login, make_user


def announce(client, headers, **fields):
    body = {"title": "Pool day", "message": "Bring towels on Friday.", "audience": "all_kids", **fields}
    return client.post("/api/parent/announcements", json=body, headers=headers)


def inbox_kinds(client, headers):
    return [n["kind"] for n in client.get("/api/me/notifications", headers=headers).json()]


def add_dad(client, db, family):
    make_user(db, "dad", models.UserRole.parent, full_name="Dad", family_id=family["family_id"])
    return login(client, "dad")


def test_announcing_to_all_kids_notifies_each_kid_and_no_parent(client, db, family, sent_emails):
    dad = add_dad(client, db, family)
    sent_emails.clear()

    response = announce(client, family["parent_h"])

    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {"id", "title", "message", "audience", "recipient_count", "created_at"}
    assert (body["title"], body["message"], body["audience"], body["recipient_count"]) == ("Pool day", "Bring towels on Friday.", "all_kids", 3)
    assert body["created_at"].endswith(("Z", "+00:00"))
    for kid_headers in family["kid_h"]:
        assert client.get("/api/me/notifications", headers=kid_headers).json()[0]["kind"] == "announcement"
    assert inbox_kinds(client, family["parent_h"]) == []
    assert inbox_kinds(client, dad) == []
    assert sent_emails == []  # kids never get announcement emails


def test_announcing_to_all_parents_emails_only_the_parents_who_want_it(client, db, family, sent_emails):
    dad = add_dad(client, db, family)
    client.put("/api/me/notification-settings", json={"email": {"mission_done": True, "approval_requests": True, "reward_requests": True, "announcements": False, "allowance": True}}, headers=dad)
    sent_emails.clear()

    response = announce(client, family["parent_h"], audience="all_parents")

    assert response.json()["recipient_count"] == 2
    assert inbox_kinds(client, family["parent_h"]) == ["announcement"]
    assert inbox_kinds(client, dad) == ["announcement"]
    assert [args[0] for name, args in sent_emails if name == "send_announcement"] == ["parent@example.com"]
    assert [args for name, args in sent_emails if name == "send_announcement"] == [
        ("parent@example.com", "Mom", "Mom", "Pool day", "Bring towels on Friday."),
    ]
    assert all(inbox_kinds(client, kid) == [] for kid in family["kid_h"])


def test_a_specific_announcement_reaches_only_the_chosen_members_once_each(client, family, sent_emails):
    ben = family["kids"][1]
    sent_emails.clear()

    response = announce(client, family["parent_h"], audience="specific", recipient_ids=[ben, ben, family["parent"]])

    assert response.json()["recipient_count"] == 2
    assert inbox_kinds(client, family["kid_h"][1]) == ["announcement"]
    assert inbox_kinds(client, family["parent_h"]) == ["announcement"]
    assert inbox_kinds(client, family["kid_h"][0]) == []
    assert inbox_kinds(client, family["kid_h"][2]) == []
    assert sent_emails == [("send_announcement", ("parent@example.com", "Mom", "Mom", "Pool day", "Bring towels on Friday."))]


def test_specific_recipients_must_be_in_the_family(client, db, family):
    stranger = make_user(db, "stranger", models.UserRole.child)  # a family of its own
    other_parent = make_user(db, "lee", models.UserRole.parent)
    for recipient in (stranger.id, other_parent.id, 9999):
        response = announce(client, family["parent_h"], audience="specific", recipient_ids=[family["kids"][0], recipient])
        assert response.status_code == 400
        assert response.json()["detail"] == "Recipients must be members of your family"
    assert inbox_kinds(client, family["kid_h"][0]) == []


def test_a_specific_announcement_needs_at_least_one_recipient(client, family):
    assert announce(client, family["parent_h"], audience="specific").status_code == 422
    assert announce(client, family["parent_h"], audience="specific", recipient_ids=[]).status_code == 422


def test_announcement_fields_are_checked(client, family):
    h = family["parent_h"]
    assert announce(client, h, title="").status_code == 422
    assert announce(client, h, title="x" * 81).status_code == 422
    assert announce(client, h, message="").status_code == 422
    assert announce(client, h, message="x" * 1001).status_code == 422
    assert announce(client, h, audience="everyone").status_code == 422


def test_only_parents_announce_and_list(client, family):
    assert announce(client, family["kid_h"][0]).status_code == 403
    assert client.get("/api/parent/announcements", headers=family["kid_h"][0]).status_code == 403


def test_the_family_sees_its_announcements_newest_first(client, db, family):
    announce(client, family["parent_h"], title="First")
    announce(client, family["parent_h"], title="Second", audience="all_parents")
    make_user(db, "lee", models.UserRole.parent)
    announce(client, login(client, "lee"), title="Elsewhere")

    listed = client.get("/api/parent/announcements", headers=family["parent_h"]).json()

    assert [(a["title"], a["audience"], a["recipient_count"]) for a in listed] == [("Second", "all_parents", 1), ("First", "all_kids", 3)]
    assert [a["title"] for a in client.get("/api/parent/announcements", headers=login(client, "lee")).json()] == ["Elsewhere"]
