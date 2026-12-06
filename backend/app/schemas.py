import re
from datetime import date, datetime, timedelta
from decimal import Decimal
from enum import Enum
from typing import Annotated, List, Literal, Optional

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, PlainSerializer, field_validator, model_validator

from .timeutil import as_utc, utcnow

# Datetimes are normalized to aware UTC both on input and on output, so the frontend
# always receives an explicit offset and SQLite round-trips do not shift times.
UTCDateTime = Annotated[datetime, AfterValidator(as_utc)]
Priority = Literal["Low", "Medium", "High"]
Password = Annotated[str, Field(min_length=8, max_length=128)]
Avatar = Annotated[Optional[str], Field(None, max_length=8)]
Color = Annotated[Optional[str], Field(None, pattern=r"^#[0-9a-fA-F]{6}$")]
Currency = Literal["HUF", "USD", "ILS", "EUR"]
# Money is exact (a Decimal, never a float) inside the app and goes out as a JSON number with at most 2 decimals.
Money = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]


USERNAME_PATTERN = re.compile(r"[A-Za-z0-9._-]{3,40}")
# Web Push services only: the server posts to a subscription's address, so it must never point anywhere else.
PUSH_HOSTS = {"fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"}
PUSH_HOST_SUFFIXES = (".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com")
PUSH_ENDPOINT_PATTERN = re.compile(r"https://([A-Za-z0-9.-]+)(?::443)?(?:/[^\s\\@#]*)?")


def push_endpoint_allowed(url: str) -> bool:
    match = PUSH_ENDPOINT_PATTERN.fullmatch(url)
    if match is None:
        return False
    host = match.group(1).lower()
    return host in PUSH_HOSTS or host.endswith(PUSH_HOST_SUFFIXES)


class UserRole(str, Enum):
    admin = "admin"
    parent = "parent"
    child = "child"


class TaskStatus(str, Enum):
    pending = "pending"
    in_progress = "in_progress"
    failed = "failed"
    completed = "completed"


class TaskRecurrence(str, Enum):
    daily = "daily"
    weekly = "weekly"
    monthly = "monthly"
    yearly = "yearly"


class TaskType(str, Enum):
    adhoc = "adhoc"
    recurring = "recurring"
    rotating = "rotating"


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Token(BaseModel):
    access_token: str
    token_type: str


class LoginForm(BaseModel):
    """The sign-in form. The name can be a username or an email address (254 characters is the longest email)."""

    username: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=256)


class Message(BaseModel):
    message: str


class Health(BaseModel):
    status: str
    version: str
    environment: str


class _UserFields(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    @field_validator("username", "full_name", mode="before", check_fields=False)
    @classmethod
    def blank_to_none(cls, value):
        # Empty strings would collide on the unique username column.
        return str(value or "").strip() or None

    @field_validator("username", check_fields=False)
    @classmethod
    def plain_username(cls, value):
        # No "@": a username must never look like somebody's email address.
        if value is not None and not USERNAME_PATTERN.fullmatch(value):
            raise ValueError("A username is 3 to 40 letters, digits, dots, dashes or underscores (no @ or spaces).")
        return value


class UserCreate(_UserFields):
    email: Optional[EmailStr] = None
    username: Optional[str] = Field(None, max_length=50)
    full_name: Optional[str] = Field(None, max_length=100)
    role: UserRole
    password: Password
    family_id: Optional[int] = None
    avatar: Avatar = None

    @model_validator(mode="after")
    def email_unless_child(self):
        if self.role != UserRole.child and not self.email:
            raise ValueError("Parents and admins need an email address")
        return self


class ChildCreate(_UserFields):
    email: Optional[EmailStr] = None
    username: Optional[str] = Field(None, max_length=50)
    full_name: Optional[str] = Field(None, max_length=100)
    password: Password
    avatar: Avatar = None
    color: Color = None


class ProfileUpdate(_UserFields):
    full_name: Optional[str] = Field(None, max_length=100)
    username: Optional[str] = Field(None, max_length=50)
    email: Optional[EmailStr] = None
    avatar: Avatar = None
    color: Color = None


class ParentCreate(_UserFields):
    full_name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    username: Optional[str] = Field(None, max_length=50)
    password: Password
    avatar: Avatar = None


class SignupRequest(_UserFields):
    family_name: str = Field(min_length=1, max_length=60)
    full_name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    username: Optional[str] = Field(None, max_length=50)
    password: Password
    avatar: Avatar = None


class JoinRequest(_UserFields):
    invite_code: str = Field(min_length=1, max_length=32)
    role: Literal["parent", "child"]
    full_name: str = Field(min_length=1, max_length=100)
    email: Optional[EmailStr] = None
    username: Optional[str] = Field(None, max_length=50)
    password: Password
    avatar: Avatar = None

    @model_validator(mode="after")
    def parents_need_email(self):
        if self.role == "parent" and not self.email:
            raise ValueError("Parents need an email address")
        return self


class UserUpdate(_UserFields):
    email: Optional[EmailStr] = None
    username: Optional[str] = Field(None, max_length=50)
    full_name: Optional[str] = Field(None, max_length=100)
    role: Optional[UserRole] = None


class PhotoUpload(BaseModel):
    data_url: str = Field(max_length=300_000)

    @field_validator("data_url")
    @classmethod
    def must_be_a_picture(cls, value: str) -> str:
        if not value.startswith(("data:image/jpeg;base64,", "data:image/png;base64,", "data:image/webp;base64,")):
            raise ValueError("Upload a JPEG, PNG or WebP picture.")
        return value


class UserRead(ORMModel):
    id: int
    email: Optional[str] = None
    email_verified: bool
    avatar_photo: Optional[str] = None
    username: Optional[str] = None
    full_name: Optional[str] = None
    role: UserRole
    created_at: UTCDateTime
    family_id: Optional[int] = None
    family_name: Optional[str] = None
    avatar: Optional[str] = None
    color: Optional[str] = None


class MeRead(UserRead):
    # The family's picture, so every screen can show it. Not repeated on the member lists.
    family_photo: Optional[str] = None
    # True for the parent who runs the family (false for other parents, kids and admins).
    is_family_owner: bool = False


class FamilyView(BaseModel):
    id: int
    name: str
    invite_code: str
    owner_id: int
    avatar_photo: Optional[str] = None
    members: List[UserRead]


class FamilyReset(BaseModel):
    # Must be the family's exact name, so a stray click cannot wipe a family.
    confirm: str
    # The caller's own password. Wrong passwords are counted like failed sign-ins.
    password: str = Field(min_length=1, max_length=128)


class FamilySummary(BaseModel):
    id: int
    name: str
    member_count: int


class AdminPasswordReset(BaseModel):
    email: str
    new_password: Password


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: Password


class EmailRequest(BaseModel):
    email: EmailStr


class TokenRequest(BaseModel):
    token: str


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: Password


class MemberPasswordReset(BaseModel):
    password: Password


class ChildRef(BaseModel):
    child_id: int


class _TaskFields(BaseModel):
    model_config = ConfigDict(use_enum_values=True, str_strip_whitespace=True)

    @field_validator("title", check_fields=False)
    @classmethod
    def title_on_one_line(cls, value):
        # Titles end up in email subjects, which cannot hold line breaks.
        return value and " ".join(value.split())

    @field_validator("start_date", check_fields=False)
    @classmethod
    def sane_start_date(cls, value):
        if value is not None and not utcnow() - timedelta(days=366) <= value <= utcnow() + timedelta(days=731):
            raise ValueError("The start date must be within the last year or the next two years.")
        return value


class TaskCreate(_TaskFields):
    title: str = Field(min_length=1, max_length=200)
    description: Optional[str] = Field(None, max_length=2000)
    due_date: Optional[UTCDateTime] = None
    start_date: Optional[UTCDateTime] = None
    priority: Optional[Priority] = None
    stars: Optional[int] = Field(None, ge=1, le=10)
    assignee_ids: List[int] = []
    recurrence: Optional[TaskRecurrence] = None
    task_type: TaskType = TaskType.adhoc
    requires_approval: bool = False


class TaskUpdate(_TaskFields):
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    description: Optional[str] = Field(None, max_length=2000)
    due_date: Optional[UTCDateTime] = None
    start_date: Optional[UTCDateTime] = None
    priority: Optional[Priority] = None
    stars: Optional[int] = Field(None, ge=1, le=10)
    status: Optional[TaskStatus] = None
    assignee_ids: Optional[List[int]] = None
    recurrence: Optional[TaskRecurrence] = None
    task_type: Optional[TaskType] = None
    requires_approval: Optional[bool] = None


class TaskStatusUpdate(BaseModel):
    status: TaskStatus


TaskEventKind = Literal["created", "completed", "approval_requested", "approved", "declined", "turn_passed", "reset", "edited"]


class TaskEventRead(ORMModel):
    id: int
    at: UTCDateTime
    kind: TaskEventKind
    child_name: Optional[str] = None
    occurrence_date: Optional[date] = None
    note: Optional[str] = None


class AssignmentRead(ORMModel):
    id: int
    child_id: int
    completed: bool
    completed_at: Optional[UTCDateTime] = None
    assigned_at: UTCDateTime
    rotation_order: Optional[int] = None
    is_active: bool = True
    awaiting_approval: bool = False


class OccurrenceRead(ORMModel):
    id: int
    task_id: int
    occurrence_date: UTCDateTime
    status: TaskStatus
    completed_at: Optional[UTCDateTime] = None
    completed_by: Optional[int] = None
    awaiting_approval: bool = False


class TaskRead(ORMModel):
    id: int
    title: str
    description: Optional[str] = None
    due_date: Optional[UTCDateTime] = None
    start_date: Optional[UTCDateTime] = None
    priority: Optional[str] = None
    stars: int = 1
    recurrence: Optional[TaskRecurrence] = None
    task_type: TaskType = TaskType.adhoc
    status: TaskStatus
    requires_approval: bool = False
    created_by: int
    created_at: UTCDateTime
    assignments: List[AssignmentRead] = []
    occurrences: List[OccurrenceRead] = []


class WeekItem(BaseModel):
    task_id: int
    occurrence_id: Optional[int] = None
    title: str
    priority: Optional[str] = None
    child_id: int
    child_name: str
    status: TaskStatus
    awaiting_approval: bool
    due_date: Optional[UTCDateTime] = None


class WeekDay(BaseModel):
    date: str
    items: List[WeekItem]


class WeekView(BaseModel):
    start: str
    days: List[WeekDay]


class RewardCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=100)
    emoji: Optional[str] = Field(None, max_length=8)
    cost: int = Field(ge=1, le=10000)


class RewardUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: Optional[str] = Field(None, min_length=1, max_length=100)
    emoji: Optional[str] = Field(None, max_length=8)
    cost: Optional[int] = Field(None, ge=1, le=10000)
    active: Optional[bool] = None


class RewardRead(ORMModel):
    id: int
    name: str
    emoji: Optional[str] = None
    cost: int
    active: bool


class RewardIdea(BaseModel):
    name: str
    emoji: str
    cost: int


class RewardSuggestionIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=100)
    emoji: Optional[str] = Field(None, max_length=8)
    cost: int = Field(ge=1, le=10)


class RewardSuggestionRead(ORMModel):
    id: int
    name: str
    emoji: Optional[str] = None
    cost: int
    child_id: int
    child_name: Optional[str] = None
    created_at: UTCDateTime


class RewardApprove(BaseModel):
    cost: Optional[int] = Field(None, ge=1, le=10000)


class RedemptionRead(ORMModel):
    id: int
    reward_id: Optional[int] = None
    reward_name: str
    reward_emoji: Optional[str] = None
    child_id: int
    child_name: str
    cost: int
    status: Literal["requested", "fulfilled"]
    created_at: UTCDateTime
    fulfilled_at: Optional[UTCDateTime] = None


class Badge(BaseModel):
    key: str
    title: str
    emoji: str
    earned: bool


class ChildStats(BaseModel):
    stars: int
    spent: int
    balance: int
    completed_count: int
    streak_days: int
    badges: List[Badge]


class ChildLeaderboardEntry(ChildStats):
    child_id: int
    name: str
    avatar: Optional[str] = None
    color: Optional[str] = None


class ParentStats(BaseModel):
    total_tasks: int
    completed_tasks: int
    pending_tasks: int
    in_progress_tasks: int
    failed_tasks: int
    children: List[ChildLeaderboardEntry]


class PushConfig(BaseModel):
    public_key: str | None


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=1, max_length=200)
    auth: str = Field(min_length=1, max_length=200)


class PushSubscriptionIn(BaseModel):
    endpoint: str = Field(min_length=1, max_length=2048)
    keys: PushKeys

    @field_validator("endpoint")
    @classmethod
    def must_be_a_push_service(cls, value: str) -> str:
        if not push_endpoint_allowed(value):
            raise ValueError("That is not a Web Push address.")
        return value


class PushEndpoint(BaseModel):
    endpoint: str = Field(min_length=1, max_length=2048)


class SuggestionIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: Optional[str] = Field(None, max_length=1000)


class SuggestionRead(ORMModel):
    id: int
    title: str
    description: Optional[str] = None
    child_id: int
    child_name: Optional[str] = None
    created_at: UTCDateTime


class CoinChangeCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    kind: Literal["good", "bad"]
    amount: int = Field(ge=1, le=100)
    reason: str = Field(min_length=1, max_length=200)


class CoinChangeRead(ORMModel):
    id: int
    kind: str
    amount: int
    reason: str
    parent_name: Optional[str] = None
    created_at: UTCDateTime


class AllowanceTargetUpdate(BaseModel):
    target: Optional[int] = Field(None, ge=0, le=1000)
    period: Literal["week", "month"]
    # Left out: unchanged. null: clears the amount.
    amount: Optional[Annotated[Decimal, Field(ge=0, le=10_000_000, decimal_places=2)]] = None
    currency: Optional[Currency] = None


class CurrencyUpdate(BaseModel):
    currency: Currency


class AllowanceRead(BaseModel):
    target: Optional[int] = None
    period: str
    amount: Optional[Money] = None
    currency: Currency
    coins: int
    period_start: str
    period_end: str
    earned: bool
    changes: List[CoinChangeRead]


MAX_MONEY = 1_000_000_000
# Amounts in, as exact decimals with at most two places. A parent may enter a negative amount.
SignedAmount = Annotated[Decimal, Field(ge=-MAX_MONEY, le=MAX_MONEY, decimal_places=2)]
PositiveAmount = Annotated[Decimal, Field(gt=0, le=MAX_MONEY, decimal_places=2)]
MoneyReason = Annotated[str, Field(min_length=1, max_length=200)]


class MoneyTransactionCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    amount: SignedAmount
    reason: MoneyReason

    @field_validator("amount")
    @classmethod
    def not_zero(cls, value: Decimal) -> Decimal:
        if value == 0:
            raise ValueError("The amount cannot be zero")
        return value


class MoneyRequestCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    # "claim": the parents owe me. "debt": I owe the parents.
    direction: Literal["claim", "debt"]
    amount: PositiveAmount
    reason: MoneyReason


class MoneyDecision(BaseModel):
    approve: bool


class MoneyTransactionRead(BaseModel):
    id: int
    amount: Money
    reason: str
    status: Literal["pending", "confirmed", "declined"]
    created_by_name: Optional[str] = None
    created_by_role: Literal["parent", "child", "system"]
    source: Optional[str] = None
    created_at: UTCDateTime
    decided_by_name: Optional[str] = None
    decided_at: Optional[UTCDateTime] = None


class MoneyView(BaseModel):
    child_id: int
    currency: Currency
    balance: Money
    transactions: List[MoneyTransactionRead]


class InvestmentIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=80)
    principal: Annotated[Decimal, Field(gt=0, le=MAX_MONEY, decimal_places=2)]
    start_date: date
    end_date: date
    # Percent per year, e.g. 5.25
    annual_rate: Annotated[Decimal, Field(ge=0, le=1000, decimal_places=4)]

    @model_validator(mode="after")
    def ends_after_it_starts(self):
        if self.end_date <= self.start_date:
            raise ValueError("The end date must be after the start date")
        return self


class InvestmentRead(BaseModel):
    id: int
    name: str
    principal: Money
    start_date: date
    end_date: date
    annual_rate: Money  # a plain number of up to 4 decimals, not money
    created_at: UTCDateTime
    earned: Money
    current_value: Money
    final_value: Money
    status: Literal["upcoming", "running", "matured"]


class InvestmentTotals(BaseModel):
    principal: Money
    current_value: Money
    final_value: Money


class InvestmentsView(BaseModel):
    child_id: int
    currency: Currency
    items: List[InvestmentRead]
    totals: InvestmentTotals


class MissionCounts(BaseModel):
    todo: int
    working: int
    waiting: int
    done: int
    overdue: int
    due_today: int


class OpenMission(BaseModel):
    task_id: int
    title: str
    kind: Literal["one_time", "repeating", "turns"]
    due_date: Optional[UTCDateTime] = None
    status: Literal["todo", "working", "waiting", "overdue"]


class AllowanceSummary(BaseModel):
    target: Optional[int] = None
    period: Literal["week", "month"]
    coins: int
    earned: bool
    amount: Optional[Money] = None


class InvestmentSummary(BaseModel):
    name: str
    principal: Money
    start_date: date
    end_date: date
    annual_rate: Money
    earned: Money
    current_value: Money
    final_value: Money
    status: Literal["upcoming", "running", "matured"]
    currency: Currency


class KidInvestmentSummary(InvestmentSummary):
    child_name: str


class KidSummary(BaseModel):
    child_id: int
    name: str
    avatar: Optional[str] = None
    currency: Currency
    stars_earned: int
    stars_spent: int
    stars_balance: int
    streak_days: int
    badges_earned: int
    missions: MissionCounts
    allowance: AllowanceSummary
    money_balance: Money
    investments_current_value: Money
    investments_final_value: Money


class ApprovalWaiting(BaseModel):
    child_name: str
    mission_title: str
    task_id: int


class RewardRequestWaiting(BaseModel):
    child_name: str
    reward_name: str
    created_at: UTCDateTime


class MoneyRequestWaiting(BaseModel):
    child_name: str
    amount: Money
    reason: str
    created_at: UTCDateTime


class Attention(BaseModel):
    approvals: List[ApprovalWaiting]
    reward_requests: List[RewardRequestWaiting]
    money_requests: List[MoneyRequestWaiting]
    mission_ideas: int
    reward_ideas: int


class CompletedCount(BaseModel):
    child_name: str
    count: int


class ParentSummary(BaseModel):
    generated_at: UTCDateTime
    family_name: str
    kids: List[KidSummary]
    attention: Attention
    completed_last_7_days: List[CompletedCount]
    investments: List[KidInvestmentSummary]


class StarsSummary(BaseModel):
    earned: int
    spent: int
    balance: int
    streak_days: int
    badges_earned: int
    badges_total: int


class MissionsSummary(BaseModel):
    counts: MissionCounts
    open: List[OpenMission]


class MoneySummary(BaseModel):
    balance: Money
    pending_count: int
    recent: List[MoneyTransactionRead]


class RewardWaiting(BaseModel):
    reward_name: str
    created_at: UTCDateTime


class RewardsSummary(BaseModel):
    waiting: List[RewardWaiting]
    redeemed_count: int


class ChildSummary(BaseModel):
    generated_at: UTCDateTime
    name: str
    currency: Currency
    stars: StarsSummary
    missions: MissionsSummary
    allowance: AllowanceSummary
    money: MoneySummary
    investments: List[InvestmentSummary]
    rewards: RewardsSummary


NotificationKind = Literal[
    "mission_assigned",
    "your_turn",
    "mission_done",
    "approval_request",
    "approved",
    "declined",
    "mission_idea",
    "reward_request",
    "reward_idea",
    "reward_decision",
    "coin_change",
    "allowance_earned",
    "announcement",
    "reply",
    "money_request",
    "money_decision",
]


class NotificationRead(ORMModel):
    id: int
    kind: NotificationKind
    title: str
    body: str
    created_at: UTCDateTime
    from_name: Optional[str] = None
    task_id: Optional[int] = None
    reward_id: Optional[int] = None
    archived: bool
    can_reply: bool
    quote: Optional[str] = None
    target: Optional[str] = None
    # What can still be done from the inbox right now: "approve", "decline" and/or "fulfill".
    actions: List[str] = []


class NotificationAction(BaseModel):
    action: Literal["approve", "decline", "fulfill"]


class ReplyIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    message: str = Field(min_length=1, max_length=500)


class EmailNotificationSettings(BaseModel):
    mission_done: bool
    approval_requests: bool
    reward_requests: bool
    announcements: bool
    allowance: bool


class NotificationSettings(BaseModel):
    email: EmailNotificationSettings


AnnouncementAudience = Literal["all_kids", "all_parents", "specific"]


class AnnouncementCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=80)
    message: str = Field(min_length=1, max_length=1000)
    audience: AnnouncementAudience
    recipient_ids: List[int] = []

    @model_validator(mode="after")
    def specific_needs_recipients(self):
        if self.audience == "specific" and not self.recipient_ids:
            raise ValueError("Choose at least one recipient")
        return self


class AnnouncementRead(ORMModel):
    id: int
    title: str
    message: str
    audience: AnnouncementAudience
    recipient_count: int
    created_at: UTCDateTime
