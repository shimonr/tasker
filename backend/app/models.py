import enum

from sqlalchemy import BigInteger, Boolean, Column, Date, DateTime, Enum, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from .database import Base


class UserRole(str, enum.Enum):
    admin = "admin"
    parent = "parent"
    child = "child"


class TaskStatus(str, enum.Enum):
    pending = "pending"
    in_progress = "in_progress"
    failed = "failed"
    completed = "completed"


class TaskType(str, enum.Enum):
    adhoc = "adhoc"
    recurring = "recurring"
    rotating = "rotating"


class RedemptionStatus(str, enum.Enum):
    requested = "requested"
    fulfilled = "fulfilled"


class Family(Base):
    __tablename__ = "families"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    # Shared with new members so they can join; regenerated on demand.
    invite_code = Column(String, unique=True, index=True, nullable=True)
    # The family's picture as a data URL, shown to every member. Null: no family photo.
    avatar_photo = Column(Text, nullable=True)
    # The parent who runs the family: only the owner edits or removes other parents, resets the family or renews the invite code.
    # A plain id without a foreign key (users and families point at each other).
    owner_id = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    members = relationship("User", back_populates="family")


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    # Kids may have no email. Unique still holds: several NULLs are allowed.
    email = Column(String, unique=True, index=True, nullable=True)
    username = Column(String, unique=True, index=True, nullable=True)
    full_name = Column(String, nullable=True)
    hashed_password = Column(String, nullable=False)
    role = Column(Enum(UserRole), nullable=False, default=UserRole.child)
    # Bumped on every password change so older tokens stop working.
    token_version = Column(Integer, nullable=False, default=0)
    # Self-signed-up accounts must open the link we email before they can sign in.
    email_verified = Column(Boolean, nullable=False, default=True)
    # When the account last became unverified (sign-up or an email change). Null while the email is confirmed.
    unverified_since = Column(DateTime(timezone=True), nullable=True)
    family_id = Column(Integer, ForeignKey("families.id"), nullable=True, index=True)
    avatar = Column(String(8), nullable=True)
    color = Column(String(7), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    family = relationship("Family", back_populates="members")
    tasks_created = relationship("Task", back_populates="creator", cascade="all, delete-orphan")
    assignments = relationship("TaskAssignment", back_populates="child", cascade="all, delete-orphan")
    completion_events = relationship("CompletionEvent", back_populates="child", cascade="all, delete-orphan")
    redemptions = relationship("Redemption", back_populates="child", cascade="all, delete-orphan")
    push_subscriptions = relationship("PushSubscription", cascade="all, delete-orphan")
    task_suggestions = relationship("TaskSuggestion", cascade="all, delete-orphan")
    reward_suggestions = relationship("RewardSuggestion", cascade="all, delete-orphan")
    coin_changes = relationship("CoinChange", foreign_keys="CoinChange.child_id", cascade="all, delete-orphan")
    money_transactions = relationship("MoneyTransaction", foreign_keys="MoneyTransaction.child_id", back_populates="child", cascade="all, delete-orphan")
    investments = relationship("Investment", cascade="all, delete-orphan")
    # Kids' allowance: the coins a kid should reach each period (null: no target yet).
    allowance_target = Column(Integer, nullable=True)
    allowance_period = Column(String(5), nullable=False, default="week")
    # The sum paid when the goal is earned, in hundredths of the currency so it stays exact. Null: none set.
    allowance_amount = Column(BigInteger, nullable=True)
    # The currency of all of a kid's money: allowance, cash flow and investments.
    currency = Column(String(3), nullable=False, default="HUF")
    # A profile photo as a data URL (a small, resized JPEG, PNG or WebP). Null: the emoji avatar is used.
    avatar_photo = Column(Text, nullable=True)
    # Parents' email preferences. Each one gates one kind of email; the in-app inbox is always on.
    email_mission_done = Column(Boolean, nullable=False, default=True)
    email_approval_requests = Column(Boolean, nullable=False, default=True)
    email_reward_requests = Column(Boolean, nullable=False, default=True)
    email_announcements = Column(Boolean, nullable=False, default=True)
    email_allowance = Column(Boolean, nullable=False, default=True)

    @property
    def family_name(self):
        return self.family.name if self.family else None


class Task(Base):
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False)
    description = Column(Text, nullable=True)
    due_date = Column(DateTime(timezone=True), nullable=True)
    start_date = Column(DateTime(timezone=True), nullable=True)
    priority = Column(String, nullable=True)
    status = Column(Enum(TaskStatus), nullable=False, default=TaskStatus.pending)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    recurrence = Column(String, nullable=True)
    task_type = Column(Enum(TaskType), nullable=False, default=TaskType.adhoc)
    # When true, a child's completion waits for a parent to approve it before stars are awarded.
    requires_approval = Column(Boolean, nullable=False, default=False)
    # Gold stars a kid earns for finishing the mission: the reward size, and the shop currency.
    stars = Column(Integer, nullable=False, default=1)

    creator = relationship("User", back_populates="tasks_created")
    assignments = relationship("TaskAssignment", back_populates="task", cascade="all, delete-orphan")
    events = relationship("TaskEvent", back_populates="task", cascade="all, delete-orphan")
    occurrences = relationship(
        "TaskOccurrence",
        back_populates="task",
        cascade="all, delete-orphan",
        order_by="TaskOccurrence.occurrence_date.desc()",
    )


class TaskEvent(Base):
    """One line in a mission's history: a completion, an approval, a turn handoff, an edit, and so on."""

    __tablename__ = "task_events"

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(20), nullable=False)
    child_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    occurrence_date = Column(Date, nullable=True)
    note = Column(Text, nullable=True)
    at = Column(DateTime(timezone=True), server_default=func.now())

    task = relationship("Task", back_populates="events")
    child = relationship("User")

    @property
    def child_name(self):
        return self.child and (self.child.full_name or self.child.username or self.child.email)


class TaskAssignment(Base):
    __tablename__ = "task_assignments"

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False)
    child_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    assigned_at = Column(DateTime(timezone=True), server_default=func.now())
    completed_at = Column(DateTime(timezone=True), nullable=True)
    completed = Column(Boolean, default=False)
    rotation_order = Column(Integer, nullable=True)
    is_active = Column(Boolean, default=True)
    awaiting_approval = Column(Boolean, nullable=False, default=False)
    reminded_at = Column(DateTime(timezone=True), nullable=True)

    task = relationship("Task", back_populates="assignments")
    child = relationship("User", back_populates="assignments")


class TaskOccurrence(Base):
    __tablename__ = "task_occurrences"

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False)
    occurrence_date = Column(DateTime(timezone=True), nullable=False)
    status = Column(Enum(TaskStatus), nullable=False, default=TaskStatus.pending)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    # Who completed it; while awaiting approval, the child waiting for it.
    completed_by = Column(Integer, nullable=True)
    awaiting_approval = Column(Boolean, nullable=False, default=False)
    reminded_at = Column(DateTime(timezone=True), nullable=True)

    task = relationship("Task", back_populates="occurrences")


class CompletionEvent(Base):
    """A star award: one row per chore a child completes. Survives task deletion and rotation resets."""

    __tablename__ = "completion_events"

    id = Column(Integer, primary_key=True, index=True)
    child_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    task_id = Column(Integer, nullable=True)
    task_title = Column(String, nullable=False)
    stars = Column(Integer, nullable=False, default=1)
    completed_at = Column(DateTime(timezone=True), nullable=False)

    child = relationship("User", back_populates="completion_events")


class Reward(Base):
    __tablename__ = "rewards"

    id = Column(Integer, primary_key=True, index=True)
    family_id = Column(Integer, ForeignKey("families.id"), nullable=False, index=True)
    name = Column(String, nullable=False)
    emoji = Column(String(8), nullable=True)
    cost = Column(Integer, nullable=False)
    active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class Redemption(Base):
    """A child spending stars on a reward. Keeps the name and cost even if the reward is later changed or deleted."""

    __tablename__ = "redemptions"

    id = Column(Integer, primary_key=True, index=True)
    reward_id = Column(Integer, ForeignKey("rewards.id", ondelete="SET NULL"), nullable=True)
    reward_name = Column(String, nullable=False)
    reward_emoji = Column(String(8), nullable=True)
    child_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    cost = Column(Integer, nullable=False)
    status = Column(Enum(RedemptionStatus), nullable=False, default=RedemptionStatus.requested)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    fulfilled_at = Column(DateTime(timezone=True), nullable=True)

    child = relationship("User", back_populates="redemptions")

    @property
    def child_name(self):
        return self.child.full_name or self.child.username or self.child.email


class AppSecret(Base):
    __tablename__ = "app_secrets"

    name = Column(String, primary_key=True)
    value = Column(String, nullable=False)


class PushSubscription(Base):
    """A browser or phone that asked for notifications. One row per push endpoint."""

    __tablename__ = "push_subscriptions"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    endpoint = Column(String, unique=True, nullable=False)
    p256dh = Column(String, nullable=False)
    auth = Column(String, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class TaskSuggestion(Base):
    """A mission a kid suggests. A parent approves it (it becomes a task) or declines it (it is removed)."""

    __tablename__ = "task_suggestions"

    id = Column(Integer, primary_key=True, index=True)
    family_id = Column(Integer, ForeignKey("families.id"), nullable=False, index=True)
    child_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    child = relationship("User")

    @property
    def child_name(self):
        return self.child.full_name or self.child.username


class RewardSuggestion(Base):
    """A reward a kid wants in the shop. A parent adds it to the shop (approve) or declines it."""

    __tablename__ = "reward_suggestions"

    id = Column(Integer, primary_key=True, index=True)
    family_id = Column(Integer, ForeignKey("families.id"), nullable=False, index=True)
    child_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    emoji = Column(String(8), nullable=True)
    cost = Column(Integer, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    child = relationship("User")

    @property
    def child_name(self):
        return self.child.full_name or self.child.username


class CoinChange(Base):
    """A parent's bonus (good) or penalty (bad) on a kid's gold coins for the current period."""

    __tablename__ = "coin_changes"

    id = Column(Integer, primary_key=True, index=True)
    child_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    parent_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    kind = Column(String(4), nullable=False)
    amount = Column(Integer, nullable=False)
    reason = Column(String(200), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    child = relationship("User", foreign_keys=[child_id])
    parent = relationship("User", foreign_keys=[parent_id])

    @property
    def parent_name(self):
        return self.parent and (self.parent.full_name or self.parent.username)


class MoneyTransaction(Base):
    """One line of a kid's cash flow: what the parents owe the kid (positive) or the kid owes the parents (negative).

    The log is permanent. Nothing edits or deletes a line; only a family reset (or removing the kid) clears it.
    Amounts are whole hundredths of the kid's currency.
    """

    __tablename__ = "money_transactions"

    id = Column(Integer, primary_key=True, index=True)
    child_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    amount = Column(BigInteger, nullable=False)
    reason = Column(String(200), nullable=False)
    # "pending", "confirmed" or "declined"
    status = Column(String(9), nullable=False, default="pending")
    # Null for a line the app adds itself (see `source`), and for one whose parent was removed.
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    # What the app added the line for, e.g. "allowance:2026-11-30" (the period's first day). Null for lines people made.
    source = Column(String(40), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    decided_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    decided_at = Column(DateTime(timezone=True), nullable=True)

    child = relationship("User", foreign_keys=[child_id], back_populates="money_transactions")
    created_by = relationship("User", foreign_keys=[created_by_id])
    decided_by = relationship("User", foreign_keys=[decided_by_id])

    @property
    def created_by_name(self):
        if self.source:
            return "Allowance"
        return self.created_by and (self.created_by.full_name or self.created_by.username)

    @property
    def created_by_role(self):
        if self.source:
            return "system"
        return "child" if self.created_by_id == self.child_id else "parent"

    @property
    def decided_by_name(self):
        return self.decided_by and (self.decided_by.full_name or self.decided_by.username)


class Investment(Base):
    """A parent-managed deposit for a kid that earns simple interest. Money in hundredths, the rate in 10,000ths of a percent."""

    __tablename__ = "investments"

    id = Column(Integer, primary_key=True, index=True)
    child_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(80), nullable=False)
    principal = Column(BigInteger, nullable=False)
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=False)
    annual_rate = Column(Integer, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


# The screen a notification of each kind opens when it has no mission or reward of its own.
NOTIFICATION_SCREENS = {
    "approval_request": "approvals",
    "mission_idea": "suggestions",
    "reward_idea": "ideas",
    "reward_request": "requests",
    "coin_change": "coins",
    "allowance_earned": "allowance",
    "money_request": "money",
    "money_decision": "money",
}


class Notification(Base):
    """An item in someone's inbox. Kinds and statuses are plain strings checked by the schemas and crud code."""

    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    recipient_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    sender_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    kind = Column(String(20), nullable=False)
    title = Column(String(120), nullable=False)
    body = Column(String(1000), nullable=False)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True)
    reward_id = Column(Integer, ForeignKey("rewards.id", ondelete="SET NULL"), nullable=True)
    # What an approval, reward or money request is about, so its action can be done from the inbox.
    # Plain ids without foreign keys: the notification outlives what it points at, and then has no actions.
    redemption_id = Column(Integer, nullable=True)
    occurrence_id = Column(Integer, nullable=True)
    transaction_id = Column(Integer, nullable=True)
    # "active", "archived" or "dismissed" (dismissed ones are hidden for good).
    status = Column(String(10), nullable=False, default="active")
    # A reply keeps the note it answers, so the sender sees what it was about.
    quote = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    sender = relationship("User", foreign_keys=[sender_id])

    @property
    def from_name(self):
        return self.sender.full_name if self.sender else None

    @property
    def can_reply(self):
        return self.sender is not None

    @property
    def archived(self):
        return self.status == "archived"

    @property
    def target(self):
        """Where tapping the notification goes: the mission or reward it is about, else the screen for its kind."""
        if self.task_id is not None:
            return f"task:{self.task_id}"
        if self.reward_id is not None and self.kind != "reward_request":
            return f"reward:{self.reward_id}"
        return NOTIFICATION_SCREENS.get(self.kind)


class Announcement(Base):
    """A message a parent sent to a group. Each recipient got their own notification."""

    __tablename__ = "announcements"

    id = Column(Integer, primary_key=True, index=True)
    family_id = Column(Integer, ForeignKey("families.id"), nullable=False, index=True)
    title = Column(String(80), nullable=False)
    message = Column(String(1000), nullable=False)
    audience = Column(String(12), nullable=False)
    recipient_count = Column(Integer, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
