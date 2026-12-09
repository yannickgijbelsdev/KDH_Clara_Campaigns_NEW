from datetime import datetime, timezone
from typing import Literal, Dict, Annotated, Any, List, Optional
from bson import ObjectId
from pydantic import BaseModel, BeforeValidator, Field, ConfigDict, EmailStr

PyObjectId = Annotated[str, BeforeValidator(lambda v: str(v) if isinstance(v, ObjectId) else v)]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class BaseDocument(BaseModel):
    model_config = ConfigDict(populate_by_name=True, arbitrary_types_allowed=True, extra="ignore")
    id: Optional[PyObjectId] = Field(default=None, alias="_id")

    @classmethod
    def from_mongo(cls, doc):
        if not doc:
            return None
        return cls(**doc)

    def to_mongo(self):
        data = self.model_dump(by_alias=True, exclude_none=True)
        data.pop("_id", None)
        return data


# ---------- Auth ----------
# Passwords: at least 10 characters; bcrypt only reads the first 72 bytes.
PASSWORD = dict(min_length=10, max_length=72)
SHORT = 200     # names, labels, subjects
LONG = 2000     # intros, descriptions, messages
HEX_COLOR = r"^#[0-9a-fA-F]{3,8}$"


class RegisterInput(BaseModel):
    email: EmailStr
    password: str = Field(**PASSWORD)
    name: str = Field(min_length=1, max_length=120)


class LoginInput(BaseModel):
    email: EmailStr
    password: str = Field(max_length=200)


class MfaVerifyInput(BaseModel):
    mfa_token: str = Field(max_length=2000)
    code: str = Field(min_length=6, max_length=64)


class MfaCodeInput(BaseModel):
    code: str = Field(min_length=6, max_length=64)


class MfaSensitiveInput(BaseModel):
    """For actions that replace the second factor: current password plus a
    current authenticator or backup code."""
    password: str = Field(min_length=1, max_length=200)
    code: str = Field(min_length=6, max_length=64)


class PasswordChangeInput(BaseModel):
    current_password: str = Field(max_length=200)
    new_password: str = Field(**PASSWORD)


class ForgotInput(BaseModel):
    email: EmailStr


class ResetInput(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(**PASSWORD)


# ---------- Contacts ----------
class ContactInput(BaseModel):
    email: EmailStr
    first_name: Optional[str] = Field(default="", max_length=SHORT)
    last_name: Optional[str] = Field(default="", max_length=SHORT)
    company: Optional[str] = Field(default="", max_length=SHORT)
    city: Optional[str] = Field(default="", max_length=SHORT)
    tags: List[Annotated[str, Field(max_length=60)]] = Field(default_factory=list, max_length=50)
    category_ids: List[str] = Field(default_factory=list, max_length=200)


class ContactUpdateInput(BaseModel):
    email: Optional[EmailStr] = None
    first_name: Optional[str] = Field(default=None, max_length=SHORT)
    last_name: Optional[str] = Field(default=None, max_length=SHORT)
    company: Optional[str] = Field(default=None, max_length=SHORT)
    city: Optional[str] = Field(default=None, max_length=SHORT)
    tags: Optional[List[Annotated[str, Field(max_length=60)]]] = Field(default=None, max_length=50)
    category_ids: Optional[List[str]] = Field(default=None, max_length=200)


class CategoryInput(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: Optional[str] = Field(default="", max_length=LONG)
    color: Optional[str] = Field(default="#7380b6", pattern=HEX_COLOR)


class SubscribeSettingsInput(BaseModel):
    website: Optional[str] = Field(default=None, max_length=300)
    form_title: Optional[str] = Field(default=None, max_length=SHORT)
    form_intro: Optional[str] = Field(default=None, max_length=LONG)
    form_thankyou: Optional[str] = Field(default=None, max_length=LONG)
    collect_city: Optional[bool] = None
    collect_categories: Optional[bool] = None
    active: Optional[bool] = None
    label_first_name: Optional[str] = Field(default=None, max_length=SHORT)
    label_last_name: Optional[str] = Field(default=None, max_length=SHORT)
    label_email: Optional[str] = Field(default=None, max_length=SHORT)
    label_city: Optional[str] = Field(default=None, max_length=SHORT)
    label_categories: Optional[str] = Field(default=None, max_length=SHORT)
    submit_text: Optional[str] = Field(default=None, max_length=80)


class PublicSubscribeInput(BaseModel):
    first_name: str = Field(default="", max_length=120)
    last_name: str = Field(default="", max_length=120)
    email: EmailStr
    city: Optional[str] = Field(default="", max_length=SHORT)
    category_ids: List[str] = Field(default_factory=list, max_length=100)


class PlanRequestInput(BaseModel):
    plan: str = Field(max_length=40)
    message: Optional[str] = Field(default="", max_length=2000)


# ---------- Campaigns ----------
class Block(BaseModel):
    id: str
    type: str
    props: dict = {}


class EmailStyle(BaseModel):
    """Whole-email look from the Builder's Style tab (the HTML itself is built in the browser)."""
    bg: Optional[str] = Field(default=None, pattern=r"^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$")
    card: Optional[str] = Field(default=None, pattern=r"^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$")
    font: Optional[str] = Field(default=None, pattern=r"^(system|helvetica|georgia|verdana)$")
    radius: Optional[int] = Field(default=None, ge=0, le=32)


class CampaignInput(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    subject: str = Field(default="", max_length=300)
    preheader: Optional[str] = Field(default="", max_length=500)
    blocks: List[Block] = Field(default_factory=list, max_length=500)
    html: str = Field(default="", max_length=2_000_000)
    style: EmailStyle = Field(default_factory=EmailStyle)


class CompanyInput(BaseModel):
    name: str = Field(min_length=1, max_length=160)


class BrandingInput(BaseModel):
    name: Optional[str] = Field(default=None, max_length=160)
    brand_primary: Optional[str] = Field(default=None, max_length=20)
    brand_accent: Optional[str] = Field(default=None, max_length=20)
    website: Optional[str] = Field(default=None, max_length=300)


class AdminCompaniesInput(BaseModel):
    company_ids: List[str] = Field(default_factory=list, max_length=2000)
    # workspace id → role of this person there (manager, editor or viewer); missing = manager
    roles: Dict[str, Literal["manager", "editor", "viewer"]] = Field(default_factory=dict, max_length=2000)


class AdminUserUpdateInput(BaseModel):
    name: Optional[str] = Field(default=None, max_length=120)
    email: Optional[EmailStr] = None
    role: Optional[str] = None


class CompanyUpdateInput(BaseModel):
    name: str = Field(min_length=1, max_length=160)


class TimezoneInput(BaseModel):
    timezone: str = Field(min_length=1, max_length=64)


class SmtpConfigInput(BaseModel):
    host: str = Field(min_length=1, max_length=255)
    port: int = Field(default=587, ge=1, le=65535)
    security: str = Field(default="starttls", max_length=20)
    username: str = Field(default="", max_length=320)
    password: Optional[str] = Field(default=None, max_length=500)
    from_email: EmailStr
    from_name: str = Field(default="", max_length=160)


class SendInput(BaseModel):
    contact_ids: Optional[List[str]] = Field(default=None, max_length=50000)  # None = all contacts
    category_ids: Optional[List[str]] = Field(default=None, max_length=200)


class ScheduleInput(BaseModel):
    scheduled_at: str = Field(max_length=40)
    contact_ids: Optional[List[str]] = Field(default=None, max_length=50000)
    category_ids: Optional[List[str]] = Field(default=None, max_length=200)
