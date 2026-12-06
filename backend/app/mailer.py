"""Transactional email through Brevo (https://developers.brevo.com/reference/sendtransacemail).

Configuration (environment):
  BREVO_API_KEY             Brevo key. An API key (xkeysib-...) uses the REST API; an SMTP key (xsmtpsib-...)
                            uses the smtp-relay.brevo.com relay. Without it emails are logged and skipped.
  BREVO_SMTP_LOGIN          SMTP login shown in Brevo (SMTP & API > SMTP). Defaults to EMAIL_SENDER_ADDRESS.
  EMAIL_SENDER_ADDRESS      A sender address verified in Brevo (required with a key).
  EMAIL_SENDER_NAME         Display name, default "Family Task Adventure".
  EMAIL_OVERRIDE_RECIPIENT  Send every email here instead (use on QA so real users get nothing).
  APP_BASE_URL              Public URL of the frontend, used for links in emails.
"""

import html
import logging
import os
import smtplib
from email.message import EmailMessage
from email.utils import formataddr
from typing import Optional

import httpx

logger = logging.getLogger("tasker.mailer")
BREVO_URL = "https://api.brevo.com/v3/smtp/email"
BREVO_SMTP_HOST = "smtp-relay.brevo.com"
BREVO_SMTP_PORT = 587


def _one_line(text: str) -> str:
    """Header values must not contain line breaks (one bad mission title must not break a mail run)."""
    return " ".join(text.split())


def app_base_url() -> str:
    return os.getenv("APP_BASE_URL", "http://localhost:5173").rstrip("/")


def _render_html(heading: str, paragraphs: list[str], cta_label: str, cta_url: str) -> str:
    body = "".join(f'<p style="margin:0 0 14px;font-size:16px;line-height:1.5">{html.escape(p)}</p>' for p in paragraphs)
    return (
        '<div style="background:#fff7d6;padding:24px;font-family:Fredoka,Nunito,Arial,sans-serif;color:#3b0764">'
        '<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:24px;padding:28px;'
        'border:4px solid #f472b6">'
        f'<h1 style="margin:0 0 16px;font-size:26px;color:#7c3aed">{html.escape(heading)}</h1>{body}'
        f'<a href="{html.escape(cta_url, quote=True)}" style="display:inline-block;margin-top:8px;background:#7c3aed;'
        f'color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">{html.escape(cta_label)}</a>'
        '<p style="margin:24px 0 0;font-size:13px;color:#9d174d">Family Task Adventure 🌈</p>'
        "</div></div>"
    )


def send_email(to_email: str, to_name: Optional[str], subject: str, heading: str, paragraphs: list[str], cta_label: str, cta_url: str, tag: str) -> bool:
    api_key = os.getenv("BREVO_API_KEY")
    sender = os.getenv("EMAIL_SENDER_ADDRESS")
    if not api_key or not sender:
        logger.warning("Email skipped (BREVO_API_KEY or EMAIL_SENDER_ADDRESS not set): %s", tag)
        return False
    override = os.getenv("EMAIL_OVERRIDE_RECIPIENT")
    if override:
        subject = f"[for {to_email}] {subject}"
    subject = _one_line(subject)
    sender_name = _one_line(os.getenv("EMAIL_SENDER_NAME", "Family Task Adventure"))
    recipient = _one_line(override or to_email)
    to_name = _one_line(to_name or to_email)
    html_content = _render_html(heading, paragraphs, cta_label, cta_url)
    text_content = "\n\n".join([heading, *paragraphs, f"{cta_label}: {cta_url}"])
    try:
        if api_key.startswith("xsmtpsib-"):
            message = EmailMessage()
            message["From"] = formataddr((sender_name, sender))
            message["To"] = recipient
            message["Subject"] = subject
            message["X-Mailin-Tag"] = f"tasker, {tag}"
            message.set_content(text_content)
            message.add_alternative(html_content, subtype="html")
            with smtplib.SMTP(BREVO_SMTP_HOST, BREVO_SMTP_PORT, timeout=10) as smtp:
                smtp.starttls()
                smtp.login(os.getenv("BREVO_SMTP_LOGIN") or sender, api_key)
                smtp.send_message(message)
        else:
            payload = {
                "sender": {"email": sender, "name": sender_name},
                "to": [{"email": recipient, "name": to_name}],
                "subject": subject,
                "htmlContent": html_content,
                "textContent": text_content,
                "tags": ["tasker", tag],
            }
            response = httpx.post(BREVO_URL, json=payload, headers={"api-key": api_key, "accept": "application/json"}, timeout=10)
            response.raise_for_status()
    except Exception as exc:  # network, SMTP and header errors alike: log the kind only, never the content
        logger.error("Brevo email (%s) failed: %s", tag, type(exc).__name__)
        return False
    return True


def send_welcome(email: str, name: Optional[str], role: str) -> bool:
    return send_email(
        email,
        name,
        "Welcome to Family Task Adventure! 🎈",
        f"Welcome aboard, {name or email}!",
        [
            f"An account has been created for you as a {role}.",
            "Ask your family admin for your password, or use “Forgot password” on the sign-in page to choose your own.",
        ],
        "Open the app",
        f"{app_base_url()}/login",
        "welcome",
    )


def send_password_reset(email: str, name: Optional[str], token: str) -> bool:
    return send_email(
        email,
        name,
        "Reset your Family Task Adventure password 🔑",
        "Let's get you back in!",
        [
            "Someone (hopefully you) asked to reset your password.",
            "The link below works for one hour. If you didn't ask for this, you can ignore this email.",
        ],
        "Choose a new password",
        f"{app_base_url()}/reset-password?token={token}",
        "password-reset",
    )


def send_task_assigned(email: str, name: Optional[str], task_title: str, parent_name: str, your_turn: bool = False) -> bool:
    if your_turn:
        subject, heading = f"It's your turn: {task_title} 🔄", "It's your turn!"
        lines = [f"“{task_title}” has been passed to you. Go get those stars!"]
    else:
        subject, heading = f"New task: {task_title} 🎯", "You have a new task!"
        lines = [f"{parent_name} gave you a new task: “{task_title}”.", "Finish it to earn shiny stars ⭐"]
    return send_email(email, name, subject, heading, lines, "See my tasks", f"{app_base_url()}/child", "task-assigned")


def send_task_completed(email: str, name: Optional[str], task_title: str, child_name: str) -> bool:
    return send_email(
        email,
        name,
        f"{child_name} finished: {task_title} 🎉",
        "Woohoo, a task is done!",
        [f"{child_name} just completed “{task_title}”."],
        "View dashboard",
        f"{app_base_url()}/parent",
        "task-completed",
    )


def send_verification(email: str, name: Optional[str], token: str) -> bool:
    return send_email(
        email,
        name,
        "Confirm your email for Family Task Adventure ✉️",
        f"Almost there, {name or email}!",
        ["Tap the button to confirm your email address. The link works for three days."],
        "Confirm my email",
        f"{app_base_url()}/verify-email?token={token}",
        "verify-email",
    )


def send_approval_request(email: str, name: Optional[str], child_name: str, task_title: str) -> bool:
    return send_email(
        email,
        name,
        f"{child_name} finished: {task_title} ✅",
        "Can you check this one?",
        [f"{child_name} says “{task_title}” is done. Approve it to give the stars, or send it back."],
        "Review approvals",
        f"{app_base_url()}/parent",
        "approval-request",
    )


def send_reminder(email: str, name: Optional[str], task_title: str) -> bool:
    return send_email(
        email,
        name,
        f"Reminder: {task_title} ⏰",
        "Mission reminder!",
        [f"“{task_title}” is still waiting for you. Finish it to earn shiny stars ⭐"],
        "See my tasks",
        f"{app_base_url()}/child",
        "reminder",
    )


def send_reward_request(email: str, name: Optional[str], child_name: str, reward_name: str) -> bool:
    return send_email(
        email,
        name,
        f"{child_name} wants {reward_name} 🎁",
        "Someone wants a reward!",
        [f"{child_name} spent stars on “{reward_name}”. Get it ready when you can."],
        "Open the dashboard",
        f"{app_base_url()}/parent",
        "reward-request",
    )


def send_allowance_earned(email: str, name: Optional[str], child_name: str, target: int, period: str) -> bool:
    return send_email(
        email,
        name,
        f"{child_name} reached the allowance goal 🏆",
        "Allowance goal reached!",
        [f"{child_name} has {target} gold coins this {period}, the goal you set."],
        "View dashboard",
        f"{app_base_url()}/parent",
        "allowance-earned",
    )


def send_announcement(email: str, name: Optional[str], sender_name: str, title: str, message: str) -> bool:
    return send_email(
        email,
        name,
        f"{title} 📣",
        title,
        [f"A message from {sender_name}:", message],
        "Open the app",
        f"{app_base_url()}/parent",
        "announcement",
    )
