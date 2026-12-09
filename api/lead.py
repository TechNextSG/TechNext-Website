"""Vercel function: every form on technext.asia becomes a lead in the Odoo CRM (technext.odoo.com).

POST /api/lead with the form's fields as JSON (site.js tnPostForm; the only place a form goes).
The lead is named "<form> - <what they need> - <company>", tagged "Website", the form it came from, the channel
(Facebook Ads, Google Ads, Search, ...) and, when the form asked, what they are interested in; and
filled in field by field: contact, company, website, email, phone in +63 / +65 form, country, job position. Source /
medium / campaign come from where the visit started (utm_* tags, ad click ids, the referrer): "Paid Ads",
"Email" (newsletters), the social network, otherwise "Website". Every form needs an email AND a mobile number.
Department (sales team) is "Marketing Dept", or "Sales Team" until that exists. The lead is NEVER assigned: no
salesperson, so everyone with Sales access sees it and whoever takes it sets the salesperson. Internal notes hold
the answers in three short groups (what they need / about them / how they found us) plus the full links at the
bottom. 4 Nov 2026 (owner): no @mention of anyone and nothing to Jeric - each new lead is emailed straight to
hello@technext.asia (LEAD_EMAILS) as an internal note with the summary. 28 Nov 2026 (owner): the note is now only
logged; hello@ gets ONE email per successful booking (book_slot). Likely spam is tagged "Possible spam",
never dropped. The Odoo API key lives only in the Vercel env var ODOO_API_KEY, never in this public repo.
"""
import calendar
import hashlib
import hmac
import html
import http.client
import json
import os
import re
import secrets
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler

ODOO = os.environ.get("ODOO_URL", "https://technext.odoo.com").rstrip("/")
KEY = os.environ.get("ODOO_API_KEY", "")
ORIGINS = ("https://technext.asia", "https://www.technext.asia")
# technext.odoo.com hosts a copy of the site and the discovery-call booking page; both post here (CORS)
CORS_ORIGINS = ("https://technext.odoo.com",)
# where every new lead is emailed (4 Nov 2026: hello@technext.asia only, nobody @mentioned, never Jeric). The old
# ODOO_NOTIFY_EMAILS / ODOO_COPY_EMAILS / ODOO_SALESPERSON env vars are ignored on purpose.
LEAD_EMAILS = ("hello@technext.asia",)
HELLO_PARTNER = 43        # Rico Duque in Odoo = hello@technext.asia: gets the one "Appointment Requested" email per booking
# first active sales team that exists ("Website" team is archived); direct / referral / messaging -> "Sales Dept"
DEPARTMENTS = ("Marketing Dept", "Sales Team")
SPAM_TAG = "Possible spam"
# an ad click leaves one of these in the landing URL -> source "Paid Ads"
AD_CLICK = re.compile(r"[?&](gclid|gbraid|wbraid|fbclid_ad|msclkid|utm_medium=(cpc|ppc|paid[a-z_]*|ads?))(=|&|$)", re.I)
EMAIL_HINT = re.compile(r"e-?mail|newsletter|brevo|sendinblue|mailchimp|sendibm|edm", re.I)
SOCIAL = (("facebook", "Facebook"), ("fb.", "Facebook"), ("instagram", "Instagram"), ("linkedin", "LinkedIn"),
          ("lnkd.in", "LinkedIn"), ("youtube", "YouTube"), ("youtu.be", "YouTube"))
# 3 Nov 2026 (owner: "proper tag of leads"): every lead also gets ONE channel tag (where the visit came from) and, when
# the form asked, ONE interest tag. Only these fixed names are ever created, so free text never turns into a tag.
# The Odoo automation "Discovery Call: thank the client + tag the lead" uses the same channel names for bookings.
CHANNEL_TAGS = ("Facebook Ads", "Google Ads", "Paid Ads", "Social media", "Email campaign", "Search", "Direct / website")
META_SOURCES = ("facebook", "fb", "ig", "instagram", "meta")
GOOGLE_CLICK = re.compile(r"[?&](gclid|gbraid|wbraid)=", re.I)
# /bir-adviser-call need key (_src/fw_needs.py) -> interest tag
BIR_NEEDS = {"covered": "BIR: Am I covered?", "einvoicing": "BIR: E-invoicing", "2307": "BIR: 2307s",
             "reports": "BIR: SLSP, SAWT, QAP", "cas": "BIR: CAS / CBA", "branches": "BIR: Branches",
             "audit": "BIR: Audit / LOA", "plugin": "Interest: Odoo plug-in", "accounting": "Interest: Odoo Accounting"}
# the home meeting form's "What do you need first?" keys, as the visitor saw them (8 Nov 2026)
MEETING_NEEDS = {"cas": "BIR CAS or CBA set-up", "plugin": "Connect Odoo to our system", "reports": "2307, SLSP, SAWT, QAP",
                 "einvoicing": "E-invoicing readiness", "accounting": "Odoo Accounting", "covered": "Not sure yet"}
# Let's Talk "I'm interested in" options and the booking page's "What do you need help with?" answers -> interest tag
TOPICS = {"Odoo Accounting": "Interest: Odoo Accounting", "Odoo Sales & CRM": "Interest: Odoo Sales & CRM",
          "Odoo Inventory": "Interest: Odoo Inventory", "Full Odoo ERP implementation": "Interest: Odoo implementation",
          "Odoo training or support": "Interest: Odoo training or support", "Website": "Interest: Website",
          "Social media management": "Interest: Social media", "Business Process Consultation": "Interest: Business process",
          "ERP Consultation": "Interest: ERP consultation", "BIR CAS Consultation": "BIR: CAS / CBA",
          "5-Day Express (BIR compliance)": "BIR: 5-Day Express", "Odoo Implementation": "Interest: Odoo implementation",
          "Connect Odoo to our current system": "Interest: Odoo plug-in",
          # 13 Nov 2026: the landers' "What is your primary goal right now?" (GOALS in _src/landers.py, sent as topic)
          "Registering CAS or CBA": "BIR: CAS / CBA",
          "Registering CAS or CBA before 30 January": "BIR: CAS / CBA",   # pages cached before 25 Nov 2026
          "E-invoicing readiness before 31 December": "BIR: E-invoicing",
          "Automating quarter end reports (SLSP, 2307s)": "BIR: SLSP, SAWT, QAP",
          "Set ups for my clients (accounting firm or consultant)": "BIR: Firm client set ups"}
GOAL_Q = "What is your primary goal right now?"

# form "source" field (or the page) -> form name (no free website offer since 28 Oct 2026: old copies are "Retired offer page"), used for the tag "Web form: <name>" and the lead title
FORMS = [
    ("audit guide", "Audit guide download"),     # 12 Nov 2026: the 2027 BIR Audit Guide PDF, gated (home hero + every blog post)
    ("bir", "BIR adviser call"),                   # older copies of the page still say "Free website with Odoo page (BIR)"
    ("quotation", "Quotation builder"),
    ("get started", "Retired offer page (/get-started)"),
    ("free website", "Retired offer page (/free-website-with-odoo)"),
    ("contact", "Contact page"),
    ("let's talk", "Let's Talk panel"),
    ("discovery call", "Discovery call booking"),
    ("meeting request", "Meeting request"),        # 8 Nov 2026: the home hero form + "Set up a meeting" (technext.asia/#start)
]
SHORT = {"Retired offer page (/get-started)": "Retired offer page", "Let's Talk panel": "Let's Talk",
         "Retired offer page (/free-website-with-odoo)": "Retired offer page", "Quotation builder": "Quotation"}
# each answer is shown as "<the form's question>: <answer>"; FORM_LABELS has the wording a form asks differently
LABELS = {"name": "Name", "company": "Company name", "website": "Website", "email": "Work email", "phone": "Phone",
          "topic": "I'm interested in", "bir_pain": "What do you need most?", "message": "Message",
          "apps": "Which Odoo apps?", "users": "How many users?", "hosting": "Hosting", "services": "Services needed",
          "timeline": "Timeline", "scope_summary": "Quotation scope",
          "team_size": "Team size", "current_website": "Current website", "call_time": "Best time to call",
          "slot": "Meeting time", "job_title": "Role", "industry": "Industry", "branches": "Branches",
          "annual_sales": "Gross annual sales", "accounting_system": "Books today",
          "cas_status": "Registered for CAS or CBA", "country": "Country", "consent": "Privacy consent"}
FORM_LABELS = {
    "BIR adviser call": {"name": "Full name", "phone": "Mobile number", "topic": GOAL_Q,
                         "accounting_system": "Accounting software", "message": "Message"},   # software: 25 Nov 2026 (Sky)
    "Retired offer page (/get-started)": {"topic": "I want", "message": "Your current website"},
    "Quotation builder": {"phone": "Mobile number", "message": "Anything else"},
    "Let's Talk panel": {"phone": "Mobile number"},
    "Audit guide download": {"phone": "Mobile number", "message": "Requested"},
    "Meeting request": {"phone": "Mobile number", "topic": GOAL_Q, "accounting_system": "Current company system", "slot": "Preferred day",
                        "call_time": "Best time to call", "message": "Anything we should know"},
}
NEED = ("topic", "bir_pain", "message", "apps", "users", "hosting", "services", "timeline", "scope_summary",
        "team_size", "current_website", "call_time", "slot")
ABOUT = ("job_title", "industry", "branches", "annual_sales", "accounting_system", "cas_status", "country")
QUOTE_FIELDS = ("apps", "users", "hosting", "services", "timeline")
# kept out of the notes: in their own lead fields already, internal codes, or the tracking group
SKIP = {"_subject", "_template", "_captcha", "_honey", "_next", "_cc", "_autoresponse", "name", "email", "phone",
        "company", "website", "source", "need", "page", "landing", "referrer", "_split", "_followup", "_sig", "_timing",
        "_eid", "_fbc", "_fbp", "_consent", "_cap", "_cap_a", "_ts", "_tk", "cf-turnstile-response", "cta"}
# pitches that arrive through the forms (paid features, SEO / followers sellers) and faker-style test data
SPAM_TEXT = re.compile(r"cover story|paid (feature|placement|article)|guest post|backlinks?|\bSEO (services|package)|"
                       r"followers|first page of google|crypto|casino|loan offer", re.I)
FAKE_COMPANY = re.compile(r"^[A-Z][a-z]+, [A-Z][a-z]+ and [A-Z][a-z]+$")
# 31 Oct: a bot in a real browser (it solves the security code) files made-up Vietnamese leads, also as forged
# discovery-call bookings. TechNext sells in PH and SG only, so Vietnamese text, +84 phones and .vn emails are dropped.
# 2 Nov it came back (430 leads): the check skipped the name, email and phone fields, and missed letters such as the
# "u" with a tilde in "Vu". Every field is checked now, and Vietnamese names typed without accents are caught too.
VIET_CHARS = re.compile("[ăđơưĩũĂĐƠƯĨŨẠ-ỹ]")
VIET_WORDS = re.compile(r"\b(cong ty|tnhh|toi muon|chung toi|bao gia|giai phap|doanh nghiep|nguoi dung|"
                        r"vui long|xin chao|cho toi|tim hieu|nguyen van)\b", re.I)
# Vietnamese name words. A post is the bot when its name and email together hold a surname plus one more name word
# ("Nguyen Van Test", "Linh Mai" + hmai@...), or when an accented name holds any of them ("Phúc Lê", "Vi Hoàng").
VIET_SURNAMES = {"nguyen", "tran", "pham", "hoang", "huynh", "phan", "vu", "vo", "dang", "bui", "duong", "ngo", "trinh",
                 "le", "mai"}
VIET_NAME_WORDS = VIET_SURNAMES | {
    "van", "thi", "anh", "tung", "hung", "dung", "quang", "hanh", "thao", "trung", "khoa", "nhat", "ngoc", "xuan",
    "thanh", "quy", "minh", "tuan", "huong", "phuong", "trang", "linh", "thu", "hoa", "bao", "lam", "lan", "chi", "co",
    "bac", "hai", "nam", "son", "long", "ly", "do", "ong", "kim", "viet", "duc", "hieu", "khanh", "thuy", "phuc", "huy",
    "tri", "trong", "ha", "ba"}
VIET_COMPANY = re.compile(r"\b(vn|viet ?nam|viet|an phat|phat dat|dai nam|viet nhat)\b", re.I)


def fold(text):
    """Lower case without accents: "Anh Tùng Nguyễn" -> "anh tung nguyen"."""
    text = unicodedata.normalize("NFKD", str(text).replace("đ", "d").replace("Đ", "D"))
    return "".join(c for c in text if not unicodedata.combining(c)).lower()


_CONN = None  # one HTTPS connection to Odoo, reused while the instance is warm (no new TLS handshake per call)
HOST = urllib.parse.urlsplit(ODOO).netloc
TIMES = []    # this request's Odoo calls: [name, status, ms]; sent back only when the request asks (_timing)
WARM = False  # False on the first request a fresh instance serves (a cold start)


def rpc(model, method, **kw):
    global _CONN
    body = json.dumps(kw).encode()
    headers = {"Authorization": f"bearer {KEY}", "Content-Type": "application/json",
               "User-Agent": "technext-website-forms/1.0"}
    for wait in (1.5, 3, 0):                              # odoo.com answers bursts with 429: back off and retry
        for attempt in (1, 2):                            # Odoo may have closed the idle connection: reconnect once
            t0 = time.monotonic()
            try:
                if _CONN is None:
                    _CONN = http.client.HTTPSConnection(HOST, timeout=15)
                _CONN.request("POST", f"/json/2/{model}/{method}", body, headers)
                r = _CONN.getresponse()
                data = r.read()
                TIMES.append([f"{model}.{method}", r.status, round((time.monotonic() - t0) * 1000)])
                break
            except (http.client.HTTPException, OSError):
                TIMES.append([f"{model}.{method}", "reconnect", round((time.monotonic() - t0) * 1000)])
                _CONN = None
                if attempt == 2:
                    raise
        if r.status == 429 and wait:
            TIMES.append(["sleep (429)", 0, round(wait * 1000)])
            time.sleep(wait)
            continue
        if r.status >= 400:
            raise urllib.error.HTTPError(f"{ODOO}/json/2/{model}/{method}", r.status,
                                         data[:300].decode(errors="replace"), r.headers, None)
        return json.loads(data or b"null")


_IDS = {}  # tag / utm ids, kept while the function instance stays warm
# creating a lead the normal way took ~8 s (timed 28 Oct): Odoo logs "Lead created", subscribes the API user and
# sends follower mails inside the call. The lead, its notes and the hello@ note are the same without them.
QUIET = {"tracking_disable": True, "mail_create_nolog": True, "mail_create_nosubscribe": True, "mail_notrack": True}
# fields our booking form may fill on the opportunity Odoo files for a booking (only where Odoo left them empty)
BOOKING_FILL = ("partner_name", "website", "source_id", "medium_id", "campaign_id", "country_id", "team_id")


def find_or_create(model, name):
    if (model, name) not in _IDS:
        ids = rpc(model, "search", domain=[["name", "=", name]], limit=1)
        _IDS[model, name] = ids[0] if ids else rpc(model, "create", vals_list=[{"name": name}])[0]
    return _IDS[model, name]


def partners(emails):
    """Odoo partners for these emails, looked up once per warm instance."""
    key = ("partners",) + tuple(emails)
    if key not in _IDS:
        _IDS[key] = [p for e in emails for p in rpc(     # oldest first: hello@ = partner 43 (Rico's own user)
            "res.partner", "search_read", domain=[["email", "=ilike", e]], fields=["name", "email"], order="id", limit=1)]
    return _IDS[key]


def lookup(model, domain):
    """First matching id or False; a miss is remembered for 5 minutes, so a team created later is picked up."""
    key = (model, json.dumps(domain))
    hit = _IDS.get(key)
    if hit is None or (hit is False and time.time() > _IDS.get(key + ("until",), 0)):
        ids = rpc(model, "search", domain=domain, limit=1)
        _IDS[key] = ids[0] if ids else False
        _IDS[key + ("until",)] = time.time() + 300
    return _IDS[key]


def clean(v, n=2000):
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(v)).strip()[:n]


def form_tag(source, page=""):
    s = (source or "").lower()
    if "let's talk" in s:                                  # 12 Nov 2026: "Let's Talk panel · /bir-cas" (the page is in it)
        return "Let's Talk panel"
    if "/bir-adviser-call" in (page or ""):
        return "BIR adviser call"
    return next((tag for key, tag in FORMS if key in s), "Other form")


# Odoo's booking page showed "e.g. +1 555-555-5555" as its example number, so Filipino clients typed their mobile after
# a +1 or +44: +1 0955 253 2192, +1 639 480 179 865, +44 995 521 6786 (7 Nov 2026 lead audit, 9 records).
# Only shapes no real US or UK number has: +1/+44 then 09..., +1/+44 then 639..., +44 then 9 (UK has no 9 mobiles).
WRONG_CC = re.compile(r"(?:1|44|63)0(9\d{9})|(?:1|44)63(9\d{9})|44(9\d{9})")


def phone_digits(phone):
    """The number's digits, with a wrong country code taken off a Philippine mobile: +1 0955 253 2192 -> 639552532192."""
    d = re.sub(r"\D", "", str(phone or ""))
    m = WRONG_CC.fullmatch(d)
    return "63" + next(g for g in m.groups() if g) if m else d


def phone_format(phone, country):
    """Typed number -> international form: 0995 390 4694 (PH) -> +63 995 390 4694, 9123 4567 (SG) -> +65 9123 4567.
    Anything it cannot read for sure is kept exactly as typed."""
    d = phone_digits(phone)
    fixed = d != re.sub(r"\D", "", phone)
    c = (country or "").lower()
    if re.fullmatch(r"(63|0)?9\d{9}", d) and (fixed or c in ("", "philippines") or phone.lstrip().startswith(("+63", "09", "63"))):
        n = d[-10:]
        return f"+63 {n[:3]} {n[3:6]} {n[6:]}"
    if re.fullmatch(r"(65)?[689]\d{7}", d) and (c == "singapore" or phone.lstrip().startswith("+65")):
        n = d[-8:]
        return f"+65 {n[:4]} {n[4:]}"
    return re.sub(r"\s+", " ", phone).strip()


# 7 Nov 2026 lead audit: bunyemaryann07@gmail.com0, ...@mail.con and the 9-digit 093689122 were filed, so the
# auto-reply and the call could never reach them. site.js and tn-booking.js run the same checks in the browser.
EMAIL_RX = re.compile(r"[^@\s]+@(?:[^@\s.]+\.)+[A-Za-z]{2,24}")
TYPO_TLDS = {"con", "cmo", "cpm", "comm", "coom", "comn", "vom", "xom", "ocm", "cim", "cm"}
TYPO_DOMAINS = {"gmail.co", "gmial.com", "gmai.com", "gmal.com", "gamil.com", "gnail.com", "gmaill.com", "gmail.om",
                "yaho.com", "yahooo.com", "yahoo.co", "hotmial.com", "hotmai.com", "outlok.com"}


def email_ok(email):
    e = str(email or "").strip()
    if not EMAIL_RX.fullmatch(e):
        return False
    dom = e.rsplit("@", 1)[1].lower()
    return dom.rsplit(".", 1)[1] not in TYPO_TLDS and dom not in TYPO_DOMAINS


def phone_ok(phone, country=""):
    """8-15 digits; for the Philippines (or no country given) a mobile must be whole: 09 + 9 digits or 63 9 + 9 digits."""
    d = phone_digits(phone)
    if not 8 <= len(d) <= 15:
        return False
    if (country or "").strip().lower() in ("", "philippines"):
        if d.startswith("09") and len(d) != 11 or d.startswith("639") and len(d) != 12:
            return False
    return True


def contact_problem(p, lenient=False):
    """"email" or "phone" when that detail is missing or mistyped, else "".
    lenient = a booking: the booking page has checked it already, and a booking lead is never dropped over a typo."""
    email, phone = str(p.get("email", "")).strip(), str(p.get("phone", ""))
    if lenient:
        return ("email" if not re.match(r"[^@\s]+@[^@\s]+\.[^@\s]+$", email) else
                "phone" if not 7 <= len(re.sub(r"\D", "", phone)) <= 15 else "")
    if not email_ok(email):
        return "email"
    return "" if phone_ok(phone, clean(p.get("country", ""), 80)) else "phone"


# 8 Nov 2026 owner: "why do I still receive leads even when the information is not complete?" Booking leads came in
# with no name, or a company that was a surname, an email address, a link or "None". Every lead now needs a real name
# and a real company name (site.js and tn-booking.js run the same check in the browser).
NO_ANSWER = re.compile(r"(?i)^(none|nothing|null|nil|n\.?\s*/?\s*a\.?|na|not applicable|no company|wala|test(ing)?|"
                       r"asdf+|qwerty|abc|xxx+|sample|unknown|private|personal|self|me|ako|-+|\.+|\?+|0+)$")


def name_ok(v):
    v = str(v or "").strip()
    return (len(re.findall(r"[^\W\d_]", v)) >= 2 and "@" not in v and not re.search(r"https?://|www\.", v, re.I)
            and len(re.findall(r"\d", v)) <= 2 and not NO_ANSWER.match(v))


def company_ok(v, name=""):
    v = str(v or "").strip()
    return (len(re.findall(r"[^\W\d_]", v)) >= 2 and not re.search(r"\S+@\S+\.\S+|https?://|www\.", v, re.I)
            and not NO_ANSWER.match(v) and not re.fullmatch(r"[^\W\d_]+\d{3,}", v))


# 24 Nov 2026 (owner): "Company website" on every form, and on the booking page (tn-booking.js), as "website".
# REQUIRED on every site form; the booking backup lead stays lenient (never dropped over it). Light check, the same
# rule as the forms' pattern (_src/sitedata.py WEBSITE_PATTERN): trimmed, no spaces, a dot between two characters
# (abc.com, www.abc.com.ph, https://abc.com/about).
WEBSITE_RX = re.compile(r"\S*[^\s.]\.[^\s.]\S*")


def website_of(p):
    """The typed website, trimmed ("" when not given)."""
    return clean(p.get("website", "") or "", 200)


def website_ok(v):
    """True when v looks like a domain (an empty value is not)."""
    return bool(v) and bool(WEBSITE_RX.fullmatch(v))


def details_problem(p):
    """"name" or "company" when that answer is missing or is not a real answer, else ""."""
    if not name_ok(p.get("name", "")):
        return "name"
    return "" if company_ok(p.get("company", "")) else "company"


def visit(p):
    """Where the visit started: (source name, medium name, campaign or "", one-line summary for the notes)."""
    land, page, ref = (clean(p.get(k, ""), 600) for k in ("landing", "page", "referrer"))
    q = {}
    for url in (page, land):                               # the first page of the visit wins
        q.update({k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlsplit(url).query).items()})
    us, um, uc = (q.get(k, "").strip()[:80] for k in ("utm_source", "utm_medium", "utm_campaign"))
    ref_host = urllib.parse.urlsplit(ref).netloc.lower()
    if any(AD_CLICK.search(u) for u in (land, page)):
        src, med, how = "Paid Ads", "Website", "Ad click"
    elif EMAIL_HINT.search(f"{us} {um}") or (not us and EMAIL_HINT.search(ref_host)):
        src, med, how = "Email", "Email", "Email campaign"
    elif (net := next((n for k, n in SOCIAL if k in f"{us.lower()} {ref_host}"), None)):
        src, med, how = net, "Social Media", net
    else:
        src, med = "Website", "Website"
        how = (f"Referred by {ref_host}" if ref_host and "technext" not in ref_host else "Website visit")
    if src == "Website" and ("google." in ref_host or "bing." in ref_host):
        how = "Search (" + ref_host.replace("www.", "") + ")"
    rows = [("Came from", how), ("Campaign", uc), ("Channel", um if um != med.lower() else ""),
            ("Link clicked", q.get("utm_content", "")[:60])]
    return src, med, uc, [(k, v) for k, v in rows if v]


def channel(p, src):
    """The one CHANNEL_TAGS name for this visit (src = the source visit() worked out)."""
    land, page, ref = (clean(p.get(k, ""), 600) for k in ("landing", "page", "referrer"))
    q = {}
    for url in (page, land):
        q.update({k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlsplit(url).query).items()})
    us = q.get("utm_source", "").strip().lower()
    if src == "Paid Ads":
        if us in META_SOURCES or "fbclid=" in f"{land} {page}":
            return "Facebook Ads"
        if us.startswith("google") or any(GOOGLE_CLICK.search(u) for u in (land, page)):
            return "Google Ads"
        return "Paid Ads"
    if src == "Email":
        return "Email campaign"
    if src in ("Facebook", "Instagram", "LinkedIn", "YouTube"):
        return "Social media"
    ref_host = urllib.parse.urlsplit(ref).netloc.lower()
    return "Search" if ("google." in ref_host or "bing." in ref_host) else "Direct / website"


def interest(p):
    """The interest tag for what the visitor picked, or "" (only fixed options become tags)."""
    need = clean(p.get("need", ""), 40)
    if need in BIR_NEEDS:
        return BIR_NEEDS[need]
    topic = clean(p.get("topic", ""), 80)
    if not topic and str(p.get("message", "")).startswith("Needs help with: "):   # the booking page's topic
        topic = clean(p["message"], 120)[len("Needs help with: "):]
    return TOPICS.get(topic, "")


def short_url(url):
    u = urllib.parse.urlsplit(url)
    return (u.netloc.replace("www.", "") + u.path) if u.netloc else url


def spam_reason(p, name, email, company):
    text = " ".join(clean(p.get(k, "")) for k in ("message", "topic", "company"))
    if SPAM_TEXT.search(text):
        return "sales pitch (" + SPAM_TEXT.search(text).group(0) + ")"
    if FAKE_COMPANY.match(company) and email.split("@")[-1].lower() in ("hotmail.com", "gmail.com", "yahoo.com", "outlook.com"):
        return "made-up company name with a free email address"
    if len(re.findall(r"https?://", text)) >= 3:
        return "message full of links"
    return ""


def bot_lead(p):
    """Why this post is the Vietnamese lead bot (nothing is filed), or "" for a real visitor."""
    text = unicodedata.normalize("NFC", " ".join(str(v) for k, v in p.items()
                                                 if not k.startswith("_") and isinstance(v, (str, int, float))))
    if VIET_CHARS.search(text):
        return "vietnamese text"
    if VIET_WORDS.search(fold(text)):
        return "vietnamese words"
    name = str(p.get("name", ""))
    words = set(re.findall(r"[a-z]+", fold(name) + " " + fold(str(p.get("email", "")).split("@")[0])))
    if words & VIET_SURNAMES and len(words & VIET_NAME_WORDS) >= 2:
        return "vietnamese name"
    if fold(name) != name.lower() and set(re.findall(r"[a-z]+", fold(name))) & VIET_NAME_WORDS:
        return "vietnamese name"
    if VIET_COMPANY.search(fold(p.get("company", ""))):
        return "vietnamese company"
    if re.sub(r"[^\d+]", "", str(p.get("phone", ""))).startswith(("+84", "0084", "84")) and \
            len(re.sub(r"\D", "", str(p.get("phone", "")))) == 11:
        return "+84 phone"
    if str(p.get("email", "")).strip().lower().endswith(".vn"):
        return ".vn email"
    return ""


def keep_typed(lead, name, phone):
    """An email that matches an existing Odoo contact links that contact, and Odoo then overwrites the
    typed name and phone with the contact's. Put back what the visitor typed."""
    want = {k: v for k, v in (("contact_name", name), ("phone", phone)) if v}
    if not want:
        return
    got = rpc("crm.lead", "read", ids=[lead], fields=list(want))
    if got and any(got[0].get(k) != v for k, v in want.items()):
        rpc("crm.lead", "write", ids=[lead], vals=want)


def booking_event(email, phone="", name="", tries=8, wait=1.5):
    """Odoo's calendar event for the booking (it appears a moment after the booking form is sent), or False when Odoo
    never filed it (the booking did not go through). The event links the opportunity Odoo filed for it."""
    match = [["partner_ids.email", "=ilike", email]] if email else []
    digits = re.sub(r"\D", "", phone)[-9:]
    if len(digits) == 9:
        match.append(["partner_ids.phone_sanitized", "=like", "%" + digits])
    if name:
        match.append(["name", "=ilike", name + " - %"])   # Odoo names it "<name> - Discovery Call with TechNext Booking"
    if not match:
        return False
    for i in range(tries):                                 # Odoo files it a moment after the booking form is sent
        since = time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(time.time() - 600))
        ids = rpc("calendar.event", "search", domain=[["create_date", ">=", since], ["appointment_type_id", "!=", False]]
                  + ["|"] * (len(match) - 1) + match, order="id desc", limit=1)
        if ids:
            return ids[0]
        time.sleep(wait)
    return False


# 25 Nov 2026 (owner: "first fill out the form, 2nd the calendar, after selecting complete the process" and "remove the
# cloudflare, dont add cloudflare in landers"; /bir-audit-trail only). Odoo's own booking form needs a Cloudflare token,
# so the lander books here instead: the visitor's lead was already filed (and signed) by this server, the time comes
# from Odoo's calendar in the lander frame, and the event is created like Odoo's booking form makes it (same type,
# invite, staff, guests, answers, reminders, Google Meet, "request" status, booking line), so the same emails go out.
BOOK_TYPE, BOOK_INVITE, BOOK_TZ = 2, 3, "Asia/Manila"
# 28 Nov 2026 (owner, Sky CTA audit): the in-page calendar runs on every lander, so every lander books here.
BOOK_PAGES = ("/bir-audit-trail", "/get-started", "/bir-adviser-call", "/bir-call", "/bir-cas-for-accountants",
              "/bir-e-invoicing-plan", "/bir-deadline", "/bir-quarter-end", "/bir-firm-deadlines")
BOOKED = {}   # lead -> {"event", "token", "partner"}, this warm instance (a double click books once)
BOOK_NEEDS = ("Registering CAS/CBA Books", "EIS / E-Invoicing Readiness (Dec 31 Deadline)",
              "Automating SLSP, 2307s, and Quarter-End reporting", "Exploring an Accounting Firm Partnership")


def _utc(local, tz):
    from datetime import timedelta, timezone
    try:
        from zoneinfo import ZoneInfo
        z = ZoneInfo(tz)
    except Exception:
        z = timezone(timedelta(hours=8))                  # Asia/Manila, no daylight saving
    return local.replace(tzinfo=z).astimezone(timezone.utc).replace(tzinfo=None)


def book_slot(lead, p):
    """Book the picked time for an already-filed lander lead. Returns (result dict, None) or (None, error code)."""
    from datetime import datetime, timedelta
    if lead in BOOKED:
        return BOOKED[lead], None
    m = re.fullmatch(r"(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)(?::00)?", str(p.get("date_time", "")).strip())
    if not m:
        return None, "slot"
    tz = str(p.get("tz") or BOOK_TZ)[:64]
    start = _utc(datetime(*map(int, m.groups())), tz)
    t = rpc("appointment.type", "read", ids=[BOOK_TYPE], fields=[
        "name", "staff_user_ids", "appointment_duration", "min_schedule_hours", "max_schedule_days", "reminder_ids",
        "event_videocall_source", "auto_confirm", "question_ids"])[0]
    try:
        staff = int(p.get("staff_user_id") or 0)
    except (TypeError, ValueError):
        staff = 0
    if staff not in t["staff_user_ids"]:
        return None, "slot"
    now = datetime.utcnow()
    # 9 Dec 2026: Odoo offers a time every 30 minutes, so only :00 and :30 are real times
    if start.minute % 30 or not (now + timedelta(hours=t["min_schedule_hours"] or 0) <= start
                                 <= now + timedelta(days=t["max_schedule_days"] or 15)):
        return None, "slot"
    stop = start + timedelta(hours=t["appointment_duration"] or 0.25)
    fmt = "%Y-%m-%d %H:%M:%S"
    staff_partner = rpc("res.users", "read", ids=[staff], fields=["partner_id"])[0]["partner_id"][0]
    ld = rpc("crm.lead", "read", ids=[lead], fields=["contact_name", "email_from", "phone", "partner_name", "website", "partner_id"])
    if not ld:
        return None, "lead"
    ld = ld[0]
    name, email, phone = (ld["contact_name"] or "").strip(), (ld["email_from"] or "").strip(), (ld["phone"] or "").strip()
    company, website = (ld["partner_name"] or "").strip(), (ld["website"] or "").strip()
    software, need = clean(p.get("software", ""), 200), str(p.get("need", "")).strip()
    if not (name and email_ok(email) and phone):
        return None, "lead"
    if need not in BOOK_NEEDS:
        need = BOOK_NEEDS[1]                                 # the lander's default goal: 31 December e-invoicing
    # this lead booked THIS time already (another instance, or a reload): hand back that booking. Same start only
    # (25 Nov 2026 lead check): matching any booking by email showed the picked time while handing back an older one.
    old = rpc("calendar.event", "search_read", domain=[["appointment_type_id", "=", BOOK_TYPE], ["start", "=", start.strftime(fmt)],
                                                      ["appointment_booker_id.email", "=ilike", email],
                                                      ["create_date", ">=", (now - timedelta(hours=2)).strftime(fmt)]],
              fields=["access_token", "appointment_booker_id"], limit=1)
    if old:
        BOOKED[lead] = {"event": old[0]["id"], "token": old[0]["access_token"], "partner": old[0]["appointment_booker_id"][0]}
        return BOOKED[lead], None
    # the time is still free of the staff member's OWN meetings (synced from Google, lunch, focus time).
    if rpc("calendar.event", "search_count", domain=[["partner_ids", "in", [staff_partner]], ["show_as", "=", "busy"],
                                                     ["appointment_type_id", "!=", BOOK_TYPE],
                                                     ["start", "<", stop.strftime(fmt)], ["stop", ">", start.strftime(fmt)]]):
        return None, "taken"
    # 9 Dec 2026 (owner): ONE person per time. Any live booking of this type with this staff member at an overlapping
    # time closes it (replaces the 27 Nov "never close a time" rule). Odoo's own page matches it with user_capacity 1
    # on appointment type 2. Our bookings are saved "free" (automation 19), so show_as is not checked here.
    if rpc("calendar.event", "search_count", domain=[["appointment_type_id", "=", BOOK_TYPE], ["partner_ids", "in", [staff_partner]],
                                                     ["start", "<", stop.strftime(fmt)], ["stop", ">", start.strftime(fmt)]]):
        return None, "taken"
    found = rpc("res.partner", "search", domain=[["email", "=ilike", email]], order="id desc", limit=1)
    partner = found[0] if found else rpc("res.partner", "create", vals_list=[{"name": name, "email": email, "phone": phone}])[0]
    # guests Odoo adds to every booking of this type (Jeric, Neil; automation 10 adds them too): copied from its latest booking made on the website
    last = rpc("calendar.event", "search_read", domain=[["appointment_type_id", "=", BOOK_TYPE], ["create_uid.share", "=", True]],
               fields=["partner_ids", "appointment_booker_id", "user_id"], order="id desc", limit=1, context={"active_test": False})
    guests = []
    if last:
        # 28 Nov 2026 owner: Pia (partner 24) is no longer on Blueprint bookings - never copy her from an older one
        skip = {(last[0]["appointment_booker_id"] or [0])[0], 24}
        lu = (last[0]["user_id"] or [0])[0]
        if lu:
            skip.add(rpc("res.users", "read", ids=[lu], fields=["partner_id"])[0]["partner_id"][0])
        guests = [g for g in last[0]["partner_ids"] if g not in skip]
    qs = rpc("appointment.question", "read", ids=t["question_ids"], fields=["name", "question_type", "answer_ids"])
    answers, lines = [], []
    for q in qs:
        label = q["name"].lower()
        if q["question_type"] in ("select", "radio", "checkbox"):
            opts = rpc("appointment.answer", "read", ids=q["answer_ids"], fields=["name"]) if q["answer_ids"] else []
            hit = next((o for o in opts if o["name"].strip() == need), None)
            if hit:
                answers.append({"question_id": q["id"], "value_answer_id": hit["id"], "partner_id": partner, "appointment_type_id": BOOK_TYPE})
                lines.append((q["name"], hit["name"]))
            continue
        val = (phone if "phone" in label else company if "company" in label else website if "website" in label
               else software if "software" in label else "")
        if val:
            answers.append({"question_id": q["id"], "value_text_box": val, "partner_id": partner, "appointment_type_id": BOOK_TYPE})
            lines.append((q["name"], val))
    e = html.escape
    desc = ("<span><strong>Contact Details</strong><br>" + e(name) + f'<br><a href="mailto:{e(email)}">{e(email)}</a>'
            + f'<br><a href="tel:{e(phone)}">{e(phone)}</a><br><br><strong>Questions</strong>'
            + "".join(f"<br><span>{e(a)}: {e(b)}</span>" for a, b in lines) + "</span>")
    vals = {
        "name": f"{name} - {t['name']} Booking", "appointment_type_id": BOOK_TYPE, "appointment_invite_id": BOOK_INVITE,
        "user_id": staff, "partner_ids": [[6, 0, list(dict.fromkeys([staff_partner] + guests + [partner]))]],
        "start": start.strftime(fmt), "stop": stop.strftime(fmt), "duration": t["appointment_duration"],
        "alarm_ids": [[6, 0, t["reminder_ids"]]], "appointment_booker_id": partner,
        "appointment_status": "booked" if t["auto_confirm"] else "request", "videocall_source": t["event_videocall_source"],
        "appointment_answer_input_ids": [[0, 0, a] for a in answers], "description": desc, "show_as": "busy",
        "booking_line_ids": [[0, 0, {"appointment_user_id": staff, "capacity_reserved": 1, "capacity_used": 1}]],
        "opportunity_id": lead,                              # one CRM record per booking (see below)
    }
    ctx = {"mail_notify_author": True, "mail_create_nolog": True, "mail_create_nosubscribe": True}
    ev = rpc("calendar.event", "create", vals_list=[vals], context=ctx)[0]
    # 25 Nov 2026 (owner "merge them"): ONE CRM record per lander booking. The lander's own lead (campaign, source,
    # tags, the full note) becomes the opportunity the booking hangs on. If Odoo's appointment app still files its own
    # opportunity (its customer came out as the first guest, Jeric), its tags move over and it is archived.
    try:
        got = rpc("calendar.event", "read", ids=[ev], fields=["opportunity_id"])[0]["opportunity_id"]
        auto = got[0] if got and got[0] != lead else 0
        upd = {"type": "opportunity", "name": vals["name"], "contact_name": name, "email_from": email, "phone": phone}
        if not ld.get("partner_id"):
            upd["partner_id"] = partner
        if auto:
            a = rpc("crm.lead", "read", ids=[auto], fields=["tag_ids", "team_id"])[0]
            if a["tag_ids"]:
                upd["tag_ids"] = [[4, x] for x in a["tag_ids"]]
            if a["team_id"]:
                upd["team_id"] = a["team_id"][0]
            rpc("calendar.event", "write", ids=[ev], vals={"opportunity_id": lead})
            rpc("crm.lead", "write", ids=[auto], vals={"active": False})
        if "team_id" not in upd:                             # Odoo's own booking opportunities sit in the Sales team
            team = rpc("crm.team", "search", domain=[["name", "=", "Sales"]], limit=1)
            if team:
                upd["team_id"] = team[0]
        rpc("crm.lead", "write", ids=[lead], vals=upd)
    except Exception as x:                                   # the booking stands either way
        print("booking -> lead merge failed:", repr(x)[:300])
    tok = rpc("calendar.event", "read", ids=[ev], fields=["access_token"])[0]["access_token"]
    BOOKED[lead] = {"event": ev, "token": tok, "partner": partner}
    try:   # as Odoo's form does: the booker has accepted, and hello@ gets "Appointment Requested"
        att = rpc("calendar.attendee", "search", domain=[["event_id", "=", ev], ["partner_id", "=", partner]])
        if att:
            rpc("calendar.attendee", "write", ids=att, vals={"state": "accepted"})
        when = (start + timedelta(hours=8)).strftime("%a %d %b %Y, %I:%M %p").replace(" 0", " ")
        host = rpc("res.users", "read", ids=[staff], fields=["name"])[0]["name"]
        page = clean(p.get("page", ""), 300).split("?")[0] or "technext.asia"
        rows = [("Call time", f"{when} (Manila time), 15 minutes"), ("Host", f"{host}, with Jeric Bulayungan and Neil Matan"),
                ("Name", name), ("Company", company), ("Email", email), ("Phone", phone), ("Website", website),
                ("Focus", need), ("Accounting software", software), ("Booked on", page)]
        # 28 Nov 2026 owner: hello@ gets ONE email per booking, only once it is booked, with everything the client filled
        # in (the form-submit note no longer emails). hello@ is Rico, the API user, so the author must be notified too.
        rpc("calendar.event", "message_post", ids=[ev], subject=f"Appointment Requested: {name} - {when}",
            body=(f"<p><strong>{e(name)}</strong> booked a {e(t['name'])}.</p><ul>"
                  + "".join(f"<li><b>{e(k)}:</b> {e(v)}</li>" for k, v in rows if v) + "</ul>"),
            partner_ids=[HELLO_PARTNER], message_type="comment", subtype_xmlid="mail.mt_comment", body_is_html=True,
            context={"mail_notify_author": True})
    except Exception as x:                                   # the booking stands; only the notice is missing
        print("booking notice failed:", repr(x)[:300])
    print("booked from lander: event", ev, "lead", lead)
    return BOOKED[lead], None


def summary(p, form, contact):
    """Everything as bulleted groups, (heading, [(label, value)]): contact / what they need / about them / how they
    found us / full links - same order in the notes and the hello@ note (which leaves out the full links)."""
    vals = {k: clean(v) for k, v in p.items() if k not in SKIP and str(v).strip()}
    vals.pop("job_title", None)                            # in the contact group
    vals.pop("country", None)
    if any(vals.get(k) for k in QUOTE_FIELDS):
        vals.pop("scope_summary", None)                    # the summary repeats them
    if vals.get("bir_pain"):
        vals.pop("topic", None)                            # the BIR page's topic is the same need, shorter
    elif vals.get("topic"):
        vals["topic"] = re.sub(r"^Need:\s*", "", vals["topic"])
    label = lambda k: question(form, k)
    need = [(label(k), vals.pop(k)) for k in NEED if k in vals]
    if form == "Meeting request" and p.get("need"):          # the home form's "What do you need first?" (a fixed key)
        need.insert(0, ("What do you need first?", MEETING_NEEDS.get(clean(p["need"], 40), clean(p["need"], 40))))
    about = [(label(k), vals.pop(k)) for k in ABOUT if k in vals]
    consent = vals.pop("consent", "")
    need += [(label(k), v) for k, v in vals.items()]       # any field added to a form later still shows up
    src, med, campaign, found = visit(p)
    page, land = clean(p.get("page", ""), 600), clean(p.get("landing", ""), 600)
    found += [("Form", form)] + [("Page", short_url(page))] * bool(page)
    if clean(p.get("cta", ""), 120):                       # 12 Nov 2026 funnel: the last button clicked before the form
        found.append(("Button clicked", clean(p.get("cta", ""), 120)))
    if land and short_url(land) != short_url(page):
        found.append(("First page", short_url(land)))
    links = [(k, v) for k, v in (("Page", page), ("First page of the visit", land),
                                 ("Referrer", clean(p.get("referrer", ""), 600)), ("Privacy consent", consent)) if v]
    groups = [("Contact", contact), ("What they need", need), ("About them", about), ("How they found us", found),
              ("Full links", links)]
    return groups, (src, med, campaign)


def question(form, key):
    return FORM_LABELS.get(form, {}).get(key) or LABELS.get(key) or key.replace("_", " ").capitalize()


def as_html(groups):
    """Each group as a bold heading with one "Question: Answer" bullet per answer; empty groups are left out."""
    return "".join(f"<p><b>{html.escape(h)}</b></p><ul>" + "".join(
        f"<li><b>{html.escape(k)}:</b> {html.escape(v)}</li>" for k, v in rows) + "</ul>" for h, rows in groups if rows)


def parse(p):
    """The form's answers, worked out without calling Odoo (make_lead and the follow-up request both use it)."""
    name, email, company = (clean(p.get(k, ""), 200) for k in ("name", "email", "company"))
    country = clean(p.get("country", ""), 80)
    phone = phone_format(clean(p.get("phone", ""), 200), country)
    country = "" if country.lower() == "other" else country
    form = form_tag(p.get("source"), p.get("page"))
    website = website_of(p)                                # shown as typed, next to the company name
    contact = [(question(form, k), v) for k, v in (("name", name), ("company", company), ("website", website),
                                                  ("job_title", clean(p.get("job_title", ""), 120)),
                                                  ("email", email), ("phone", phone), ("country", country)) if v]
    groups, (src_name, med_name, campaign) = summary(p, form, contact)
    need = re.sub(r"^Need:\s*", "", clean(p.get("bir_pain") or p.get("topic") or "", 60))
    spam = spam_reason(p, name, email, company)
    return name, email, company, country, phone, form, groups, src_name, med_name, campaign, need, spam


# Meta Conversions API: the booking page (technext.odoo.com) fires the browser Lead only after cookie consent, so the
# server sends the same Lead too (same event_id = Meta counts it once). Only requests that carry "_eid" (the booking
# page, and since 13 Nov 2026 every technext.asia form via site.js, sent on the split follow-up) are sent; hashed email/phone only with cookie consent, otherwise just the ad click id (fbc) + IP/UA.
# Off until META_CAPI_TOKEN (Events Manager > dataset > Settings > Conversions API > Generate access token) is set.
CAPI_PIXEL = os.environ.get("META_PIXEL_ID", "1959782781295555")
CAPI_TOKEN = os.environ.get("META_CAPI_TOKEN", "")


def capi_lead(p, email, phone, ip, ua, test_code=""):
    eid = clean(p.get("_eid", ""), 80)
    if not (CAPI_TOKEN and eid):
        return False
    sha = lambda v: hashlib.sha256(v.strip().lower().encode()).hexdigest()
    user = {"client_ip_address": ip[:64], "client_user_agent": ua[:400]}
    fbc = clean(p.get("_fbc", ""), 300)
    if re.match(r"fb\.1\.\d+\.[\w-]+$", fbc):
        user["fbc"] = fbc
    if p.get("_consent") == "yes":
        if email:
            user["em"] = [sha(email)]
        digits = re.sub(r"\D", "", phone or "")
        if digits:
            user["ph"] = [sha("63" + digits[1:] if digits.startswith("0") else digits)]
        if re.match(r"fb\.1\.\d+\.\d+$", clean(p.get("_fbp", ""), 80)):
            user["fbp"] = p["_fbp"]
    event = {"event_name": "Lead", "event_time": int(time.time()), "event_id": eid, "action_source": "website",
             "event_source_url": clean(p.get("page", ""), 600), "user_data": user,
             "custom_data": {"content_name": clean(p.get("source", ""), 80)}}
    form = {"data": json.dumps([event]), "access_token": CAPI_TOKEN}
    if test_code:                                          # shows in Events Manager > Test events only, never counted
        form["test_event_code"] = test_code
    body = urllib.parse.urlencode(form).encode()
    try:
        urllib.request.urlopen(f"https://graph.facebook.com/v21.0/{CAPI_PIXEL}/events", data=body, timeout=4).read()
        return True
    except Exception as e:                                 # measurement only: never blocks the lead
        print("capi failed:", repr(e)[:300])
        return False


# 29 Nov 2026 owner "Fix 233 tracking": Ad 233 sends people to the Odoo booking page (technext.odoo.com/book/...).
# A booking there never reached Meta as a Lead (no pixel on Odoo's appointment pages), so Meta counted 2 leads for
# 5 real bookings (22-29 Nov) and starved the ad. A script in Odoo's website head code (meta-booking-lead) posts the
# booking's confirmation token from /calendar/view/<token>?state=new; this checks the booking in Odoo and sends one
# server Lead (event_id odoo-booking-<event id>, so a repeat counts once). Lander bookings (filed by the API user)
# already sent their Lead at the form step and are skipped. No consent banner on Odoo, so like capi_lead without
# consent: only the ad click id (fbc from the fbclid the ad adds) + IP/UA, never email or phone.
API_UID = int(os.environ.get("ODOO_API_UID", "14"))
BOOKING_LEADS = {}   # event id -> sent, this warm instance


def odoo_booking_lead(token, p, ip, ua):
    test = clean(p.get("_test", ""), 30)
    test = test if re.match(r"TEST\w{2,25}$", test) else ""
    if not (CAPI_TOKEN and KEY):
        return "off"
    if not re.match(r"[\w-]{20,80}$", token):
        return "token"
    ev = rpc("calendar.event", "search_read", domain=[["access_token", "=", token], ["appointment_type_id", "!=", False]],
             fields=["id", "create_date", "create_uid"], limit=1)
    if not ev:
        return "none"
    ev = ev[0]
    created = calendar.timegm(time.strptime(ev["create_date"][:19], "%Y-%m-%d %H:%M:%S"))
    if not test:
        if (ev.get("create_uid") or [0])[0] == API_UID:
            return "lander"                                # its Lead went at the lander form step
        if time.time() - created > 7200:
            return "old"                                   # a link opened again later, not a new booking
        if ev["id"] in BOOKING_LEADS:
            return "sent"
    page = urllib.parse.urlsplit(clean(p.get("page", ""), 600))
    page = f"{ODOO}{page.path}" if page.netloc == HOST and page.path.startswith(("/appointment", "/book")) else f"{ODOO}/appointment"
    ok = capi_lead({"_eid": f"odoo-booking-{ev['id']}", "_fbc": p.get("_fbc", ""), "page": page,
                    "source": "Odoo booking page"}, "", "", ip, ua, test)
    if ok and not test:
        BOOKING_LEADS[ev["id"]] = True
    print("odoo booking lead:", ev["id"], "sent" if ok else "failed", "fbc" if p.get("_fbc") else "no fbc", "TEST" if test else "")
    return "sent" if ok else "failed"


# CAPTCHA (31 Oct 2026, owner): every site form asks for a typed code after it is filled in (site.js captchaStep).
# GET /api/lead?captcha=1 returns the code as a distorted SVG plus a signed token; nothing is stored, the token
# carries its expiry and an HMAC of the answer. Every lead must send a valid token + answer, except NO_CAPTCHA_FORMS:
# the discovery-call booking (tn-booking.js on technext.odoo.com), where Odoo's appointment app has filed it already.
# The technext.odoo.com copy of the site falls back to Odoo's own form when refused (odoo-bridge.js), until re-synced.
# 31 Oct later: a bot read the answer out of the first version (the letters were SVG <text>) and reused one solved
# token for a burst of leads. Now the letters are drawn as jittered strokes in a shuffled path (no text to read),
# a token works once, each sender IP may file LEAD_RATE leads per LEAD_WINDOW, and a post that names none of our
# forms ("Other form") is answered OK but never filed. A shared flood breaker (flood_ok) caps leads for all instances.
CAP_CHARS = "ACDEFHJKMNPRTUVWXY34679"     # no look-alikes (0/O, 1/I/L, 2/Z, 5/S, 8/B)
CAP_TTL = 600
NO_CAPTCHA_FORMS = ("Discovery call booking",)
# 13 Nov 2026 owner: "remove the cloudflare in landing pages". The lander forms (data-no-captcha) show no Cloudflare box
# and no typed code. Instead the page silently fetches a signed ticket (GET ?ticket=1) on the first touch of the form;
# the lead must bring it back at least TICKET_MIN s and at most TICKET_TTL s later, once only. Only these form tags may
# use a ticket; rate_ok, flood_ok and bot_lead still apply to them.
TICKET_FORMS = ("BIR adviser call", "Meeting request")
TICKET_MIN, TICKET_TTL = 3, 3600
LEAD_RATE, LEAD_WINDOW = 3, 600
USED_TOKENS = {}   # nonce -> expiry, this warm instance
RECENT = {}        # sender ip -> [lead times], this warm instance
# The two limits above live in one warm instance; a flood spread over many instances (15,816 fake leads on 31 Oct)
# passes them. Odoo is the one place every instance shares, so it is the circuit breaker: when FLOOD_MAX "Website"
# leads were filed in the last FLOOD_WINDOW seconds, new posts are refused (the visitor is shown the email address).
# Busiest real hour so far (Facebook ads, 29 Oct) filed 6 in 10 minutes. 2 Nov the bot paced itself just under the
# 10-minute cap (430 leads in 7 hours), so an hourly cap (FLOOD_HOUR_MAX) sits on top of it.
FLOOD_MAX, FLOOD_WINDOW = int(os.environ.get("LEAD_FLOOD_MAX", "15")), 600
FLOOD_HOUR_MAX = int(os.environ.get("LEAD_FLOOD_HOUR_MAX", "20"))
FLOOD = {"until": 0}  # this instance remembers a tripped breaker for a minute (no Odoo call per bot post)
# stroke font on a 10 x 14 grid (y down): each character is a list of polylines
GLYPHS = {
    "A": [[(0, 14), (5, 0), (10, 14)], [(2.5, 8), (7.5, 8)]],
    "C": [[(10, 2), (7, 0), (3, 0), (0, 4), (0, 10), (3, 14), (7, 14), (10, 12)]],
    "D": [[(0, 0), (0, 14), (6, 14), (10, 10), (10, 4), (6, 0), (0, 0)]],
    "E": [[(10, 0), (0, 0), (0, 14), (10, 14)], [(0, 7), (7, 7)]],
    "F": [[(10, 0), (0, 0), (0, 14)], [(0, 7), (7, 7)]],
    "H": [[(0, 0), (0, 14)], [(10, 0), (10, 14)], [(0, 7), (10, 7)]],
    "J": [[(10, 0), (10, 10), (7, 14), (3, 14), (0, 11)]],
    "K": [[(0, 0), (0, 14)], [(10, 0), (0, 8)], [(3, 6), (10, 14)]],
    "M": [[(0, 14), (0, 0), (5, 8), (10, 0), (10, 14)]],
    "N": [[(0, 14), (0, 0), (10, 14), (10, 0)]],
    "P": [[(0, 14), (0, 0), (7, 0), (10, 2), (10, 5), (7, 7), (0, 7)]],
    "R": [[(0, 14), (0, 0), (7, 0), (10, 2), (10, 5), (7, 7), (0, 7)], [(5, 7), (10, 14)]],
    "T": [[(0, 0), (10, 0)], [(5, 0), (5, 14)]],
    "U": [[(0, 0), (0, 10), (3, 14), (7, 14), (10, 10), (10, 0)]],
    "V": [[(0, 0), (5, 14), (10, 0)]],
    "W": [[(0, 0), (2.5, 14), (5, 5), (7.5, 14), (10, 0)]],
    "X": [[(0, 0), (10, 14)], [(10, 0), (0, 14)]],
    "Y": [[(0, 0), (5, 7), (10, 0)], [(5, 7), (5, 14)]],
    "3": [[(0, 1), (3, 0), (8, 0), (10, 2), (10, 5), (7, 7), (3, 7)], [(7, 7), (10, 9), (10, 12), (8, 14), (3, 14), (0, 13)]],
    "4": [[(7, 14), (7, 0), (0, 10), (10, 10)]],
    "6": [[(9, 1), (6, 0), (3, 0), (0, 4), (0, 11), (3, 14), (7, 14), (10, 11), (10, 9), (7, 7), (3, 7), (0, 9)]],
    "7": [[(0, 0), (10, 0), (4, 14)]],
    "9": [[(10, 5), (7, 7), (3, 7), (0, 5), (0, 3), (3, 0), (7, 0), (10, 3), (10, 10), (7, 14), (3, 14), (1, 13)]],
}


def _cap_mac(exp, nonce, answer):
    secret = (os.environ.get("CAPTCHA_SECRET") or KEY or "dev").encode()
    return hmac.new(secret, f"cap:{exp}:{nonce}:{answer.upper()}".encode(), hashlib.sha256).hexdigest()[:32]


def captcha():
    import math, secrets
    rnd = secrets.SystemRandom()
    answer = "".join(rnd.choice(CAP_CHARS) for _ in range(5))
    exp, nonce = int(time.time()) + CAP_TTL, secrets.token_hex(8)
    strokes = []
    for i, ch in enumerate(answer):                      # each letter: own size, slant, turn, jittered points
        s = rnd.uniform(2.3, 2.7)
        a, k = math.radians(rnd.uniform(-22, 22)), rnd.uniform(-0.25, 0.25)
        ox, oy = 14 + i * 36 + rnd.uniform(-3, 3), 14 + rnd.uniform(-5, 5)
        for line in GLYPHS[ch]:
            pts = []
            for x, y in line:
                x, y = (x - 5 + k * (y - 7)) * s, (y - 7) * s
                x, y = x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a)
                pts.append((ox + 12 + x + rnd.uniform(-1, 1), oy + 17 + y + rnd.uniform(-1, 1)))
            strokes.append(pts)
    for _ in range(4):                                   # short stray strokes in the same ink
        x, y = rnd.uniform(0, 190), rnd.choice([rnd.uniform(3, 9), rnd.uniform(55, 61)])
        strokes.append([(x, y), (x + rnd.uniform(-8, 8), y + rnd.uniform(-3, 3))])
    rnd.shuffle(strokes)                                 # drawing order says nothing about reading order
    d = " ".join("M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in pts) for pts in strokes)
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 64" width="200" height="64" role="img" '
             'aria-label="Security code image"><rect width="200" height="64" rx="10" fill="#eef3fb"/>']
    for _ in range(6):                                   # light noise curves
        parts.append(f'<path d="M0 {rnd.randint(6, 58)} Q100 {rnd.randint(0, 64)} 200 {rnd.randint(6, 58)}" '
                     f'stroke="#{rnd.choice(["9db4dc", "b9c8e4", "7f9bcf"])}" stroke-width="{rnd.choice([1, 1.5, 2])}" fill="none"/>')
    parts.append(f'<path d="{d}" stroke="#1d4f9e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>')
    for _ in range(40):                                  # speckles
        parts.append(f'<circle cx="{rnd.randint(0, 200)}" cy="{rnd.randint(0, 64)}" r="{rnd.choice([.8, 1, 1.3])}" fill="#5a7fc0" opacity=".5"/>')
    parts.append("</svg>")
    return {"ok": True, "svg": "".join(parts), "token": f"{exp}.{nonce}.{_cap_mac(exp, nonce, answer)}"}


def ticket():
    iat, nonce = int(time.time()), secrets.token_hex(8)
    return {"ok": True, "ticket": f"{iat}.{nonce}.{_cap_mac(iat, nonce, 'TICKET')}"}


def ticket_ok(tk):
    try:
        iat, nonce, mac = str(tk).split(".")
        age = time.time() - int(iat)
    except ValueError:
        return False
    if not (TICKET_MIN <= age <= TICKET_TTL) or nonce in USED_TOKENS:
        return False
    if not hmac.compare_digest(mac, _cap_mac(iat, nonce, "TICKET")):
        return False
    USED_TOKENS[nonce] = int(iat) + TICKET_TTL
    return True


def captcha_ok(token, answer):
    try:
        exp, nonce, mac = str(token).split(".")
        if int(exp) < time.time() or nonce in USED_TOKENS:
            return False
    except ValueError:
        return False
    answer = re.sub(r"\s+", "", str(answer or ""))[:12]
    if not (answer and hmac.compare_digest(mac, _cap_mac(exp, nonce, answer))):
        return False
    now = time.time()
    for n in [n for n, e in USED_TOKENS.items() if e < now]:
        del USED_TOKENS[n]
    USED_TOKENS[nonce] = int(exp)
    return True


# Cloudflare Turnstile (3 Nov 2026, owner): once TURNSTILE_SECRET_KEY is set on Vercel (sensitive), every lead must
# carry a Turnstile token (_ts) that Cloudflare's siteverify accepts, and the typed code above is no longer asked
# for. GET /api/lead?guard=1 tells site.js which check is on, so the secret alone switches it (no rebuild); without
# it the typed code stays in force. Cloudflare makes a token single-use and valid for 5 minutes.
# GET /api/lead?tscheck=<token> verifies one token and files nothing (live check of the secret).
# Widget "technext.asia lead forms" (Managed) in the hello@technext.asia Cloudflare account; the site key is public.
TS_SITE = os.environ.get("TURNSTILE_SITE_KEY", "0x4AAAAAAFxetF_H5fXzGUJj")
TS_SECRET = os.environ.get("TURNSTILE_SECRET_KEY", "")
TS_VERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
# 3 Nov live check: siteverify said success twice for the same token a minute apart, so a token is also kept here
# (hash -> expiry, this warm instance) and refused the second time.
TS_USED = {}


def turnstile_ok(token, ip=""):
    token = str(token or "")
    if not token or len(token) > 2048:
        return False
    now, key = time.time(), hashlib.sha256(token.encode()).hexdigest()[:32]
    for k in [k for k, e in TS_USED.items() if e < now]:
        del TS_USED[k]
    if key in TS_USED:
        print("turnstile reused", ip[:64])
        return False
    TS_USED[key] = now + 600
    body = {"secret": TS_SECRET, "response": token}
    if ip:
        body["remoteip"] = ip
    try:
        with urllib.request.urlopen(TS_VERIFY, data=urllib.parse.urlencode(body).encode(), timeout=6) as r:
            j = json.loads(r.read())
    except Exception as e:     # Cloudflare unreachable (a sender can't cause this): rate limit + flood breaker still apply
        print("turnstile verify failed:", repr(e)[:300])
        return True
    if not j.get("success") or j.get("action") not in (None, "", "lead"):
        print("turnstile refused:", j.get("error-codes"), j.get("action"), ip[:64])
        return False
    return True


def rate_ok(ip):
    now = time.time()
    hits = [t for t in RECENT.get(ip, []) if t > now - LEAD_WINDOW]
    if len(hits) >= LEAD_RATE:
        RECENT[ip] = hits
        return False
    RECENT[ip] = hits + [now]
    if len(RECENT) > 5000:
        RECENT.clear()
    return True


def flood_ok():
    """False while too many website leads were filed in the last FLOOD_WINDOW seconds or the last hour
    (all instances, via Odoo)."""
    if time.time() < FLOOD["until"]:
        return False
    hour = time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(time.time() - 3600))
    since = time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(time.time() - FLOOD_WINDOW))
    got = rpc("crm.lead", "search_read", domain=[["create_date", ">=", hour], ["tag_ids", "in", [find_or_create("crm.tag", "Website")]]],
              fields=["create_date"], limit=FLOOD_HOUR_MAX, context={"active_test": False})  # archived spam still counts
    n = sum(x["create_date"] >= since for x in got)
    if n >= FLOOD_MAX or len(got) >= FLOOD_HOUR_MAX:
        FLOOD["until"] = time.time() + 60
        return False
    return True


def sign(lead):
    """Proof that this server filed the lead, so only the visitor's own follow-up request can add the note."""
    return hmac.new(KEY.encode(), f"lead:{lead}".encode(), hashlib.sha256).hexdigest()[:32]


def make_lead(p):
    name, email, company, country, phone, form, groups, src_name, med_name, campaign, need, spam = parse(p)
    title = " - ".join(x for x in (SHORT.get(form, form), need[:60], company or name or email) if x)
    # one at a time: parallel calls trip odoo.com's rate limit (429)
    tags = [find_or_create("crm.tag", "Website"), find_or_create("crm.tag", "Web form: " + form)]
    chan, want = channel(p, src_name), interest(p)
    extra = [find_or_create("crm.tag", t) for t in (chan, want) if t]
    if spam:
        tags.append(find_or_create("crm.tag", SPAM_TAG))
    team = next((t for t in (lookup("crm.team", [["name", "=", d]]) for d in DEPARTMENTS) if t), False)
    vals = {
        "type": "lead",
        "user_id": False,                                  # never auto-assigned (owner, 4 Nov 2026)
        "team_id": team,
        "name": title[:200],
        "contact_name": name, "partner_name": company, "email_from": email, "phone": phone,
        "description": as_html(groups),                    # html field, shown as Internal Notes
        "tag_ids": [[6, 0, tags + extra]],
        "source_id": find_or_create("utm.source", src_name),
        "medium_id": find_or_create("utm.medium", med_name),
    }
    website = website_of(p)
    if website_ok(website):                                # crm.lead's own Website field (a booking's odd value: notes only)
        vals["website"] = website
    if p.get("job_title"):
        vals["function"] = clean(p["job_title"], 120)
    if country:
        vals["country_id"] = lookup("res.country", [["name", "=ilike", country]])
    if campaign:
        try:                                               # a campaign the API user cannot create never blocks the lead
            vals["campaign_id"] = find_or_create("utm.campaign", campaign)
        except Exception as e:
            print("campaign not set:", repr(e)[:300])
    info = (form, groups, spam)
    if form == "Discovery call booking" and (email or phone or name):
        # Odoo's appointment app files the booking itself, as an opportunity linked to the calendar event. The Odoo
        # automation "Discovery Call: thank the client + tag the lead" tags it, clears the salesperson, emails the
        # lead to hello@ and emails the client (3-4 Nov 2026). Here: add this form's details to it, and never file a
        # second lead for the same booking.
        def after():
            event = booking_event(email, phone, name)
            if event:
                opp = (rpc("calendar.event", "read", ids=[event], fields=["opportunity_id"])[0]["opportunity_id"] or [0])[0]
                try:
                    have = rpc("crm.lead", "read", ids=[opp], fields=list(BOOKING_FILL))[0] if opp else None
                except urllib.error.HTTPError as e:    # still assigned to a host the API user cannot see: Odoo has it all
                    print("booking opportunity not visible:", opp, e.code)
                    have = None
                if have is not None:
                    upd = {k: v for k, v in vals.items() if k in BOOKING_FILL and v and not have.get(k)}
                    # added to Odoo's own tags; the channel tag is the automation's (from Odoo's own source / medium)
                    upd["tag_ids"] = [[4, t] for t in tags + [find_or_create("crm.tag", want)] * bool(want)]
                    rpc("crm.lead", "write", ids=[opp], vals=upd)
                    rpc("crm.lead", "message_post", ids=[opp], body_is_html=True, message_type="comment",
                        subtype_xmlid="mail.mt_note", body="<p><b>Booking form details</b></p>" + as_html(groups))
                if opp:
                    send_now(opp, email)                   # the client's "We have your call request" email + hello@ note
                return
            # Odoo never filed the booking: a lead for the team to call, and the auto-reply (rule 11) tells the visitor.
            # Only with every detail the team needs (owner, 8 Nov 2026): a strict email + mobile, a name and a company.
            miss = contact_problem(p) or details_problem(p)
            if miss:
                print("booking not filed, incomplete:", miss)
                return
            flag = [("Check first", [("Booking", "Not confirmed in Odoo (no calendar event). "
                                                 "Please contact them to set the call time.")])]
            lead = rpc("crm.lead", "create", vals_list=[dict(
                vals, description=as_html(flag + groups),
                tag_ids=[[6, 0, tags + extra + [find_or_create("crm.tag", "Booking not confirmed")]]])], context=QUIET)[0]
            keep_typed(lead, name, phone)
            follow_up(lead, form, flag + groups, spam)
        return None, after
    lead = rpc("crm.lead", "create", vals_list=[vals], context=QUIET)[0]

    def after():
        keep_typed(lead, name, phone)
        follow_up(lead, *info)
    return lead, after


def send_now(lead, email=""):
    """Send this lead's queued emails now. Odoo's mail queue runs hourly, and on 3 Nov 2026 its "run now" trigger
    waited 20+ minutes, so the visitor's auto-reply sat unsent. Runs after the visitor has their answer; a failure
    only leaves the emails for the queue. email: also the visitor's own queued email (a booking assigned to a host
    the API user cannot see)."""
    try:
        mine = [["res_id", "=", lead]] if not email else ["|", ["res_id", "=", lead], ["email_to", "=ilike", email]]
        ids = rpc("mail.mail", "search", domain=[["model", "=", "crm.lead"], ["state", "=", "outgoing"]] + mine)
        if ids:
            rpc("mail.mail", "send", ids=ids)
    except Exception as e:
        print("send now failed:", lead, repr(e)[:300])


def follow_up(lead, form, groups, spam):
    """Email the new lead to hello@technext.asia: an internal note with the summary that @mentions Rico (26 Nov 2026).
    Runs after the visitor has their answer."""
    # the Odoo "Lead gate" automation archives an incomplete lead the moment it is created (8 Nov 2026): no note,
    # no emails for it (archived records are left out of a search)
    if not rpc("crm.lead", "search_count", domain=[["id", "=", lead]]):
        print("lead", lead, "archived by the Odoo lead gate: no note, no emails")
        return
    flag = [("Check first", [("Possible spam", spam)])] if spam else []
    # 28 Nov 2026 (owner "the only thing I should receive is the successful booking with the client's details"):
    # the summary note is still logged on the lead, but it no longer emails hello@ - hello@ gets one email when the
    # client actually books (book_slot / Odoo's "Appointment Requested"). Jeric is the salesperson (automation 17).
    body = (f"<p>New lead from the <b>{html.escape(form)}</b>.</p>"
            + as_html(flag + [g for g in groups if g[0] != "Full links"]))          # full links stay in the notes
    rpc("crm.lead", "message_post", ids=[lead], message_type="comment", subtype_xmlid="mail.mt_note",
        body_is_html=True, body=body)                      # an internal note with no partners notifies nobody
    send_now(lead)                                         # the visitor's auto-reply (rule 11)


class handler(BaseHTTPRequestHandler):
    def _cors(self):
        origin = self.headers.get("Origin", "")
        if origin in CORS_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Accept")
            self.send_header("Access-Control-Max-Age", "86400")
            self.send_header("Vary", "Origin")

    def do_OPTIONS(self):
        self.send_response(204 if self.headers.get("Origin", "") in CORS_ORIGINS else 403)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _send(self, code, obj):
        if getattr(self, "_timing", False):              # where the time went (diagnostics; no lead data in it)
            obj = dict(obj, t={"cold": self._cold, "total_ms": round((time.monotonic() - self._t0) * 1000),
                               "calls": list(TIMES)})
        body = json.dumps(obj).encode()
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        self.wfile.flush()

    def do_POST(self):
        global WARM
        self._t0, self._cold, WARM = time.monotonic(), not WARM, True
        TIMES.clear()
        if self.headers.get("Origin", "") not in ORIGINS + CORS_ORIGINS:
            return self._send(403, {"ok": False, "error": "origin"})
        n = int(self.headers.get("Content-Length") or 0)
        if not 0 < n <= 20000:
            return self._send(413, {"ok": False, "error": "size"})
        try:
            p = json.loads(self.rfile.read(n))
            assert isinstance(p, dict)
        except Exception:
            return self._send(400, {"ok": False, "error": "json"})
        self._timing = bool(p.get("_timing"))
        if p.get("_honey"):
            return self._send(200, {"ok": True})            # bots get the normal answer, nothing is filed
        if p.get("_book"):                                 # the lander's picked time (book_slot above)
            try:
                lead = int(p["_book"])
            except (TypeError, ValueError):
                return self._send(400, {"ok": False, "error": "lead"})
            if not KEY:
                return self._send(503, {"ok": False, "error": "not configured"})
            if not hmac.compare_digest(str(p.get("_sig", "")), sign(lead)):
                return self._send(403, {"ok": False, "error": "sig"})
            if urllib.parse.urlsplit(str(p.get("page", ""))).path.rstrip("/") not in BOOK_PAGES:
                return self._send(403, {"ok": False, "error": "page"})
            try:
                got, err = book_slot(lead, p)
            except Exception as e:
                print("lander booking failed:", repr(e)[:500])
                return self._send(502, {"ok": False, "error": "crm"})
            if err:
                return self._send(409 if err == "taken" else 400, {"ok": False, "error": err})
            return self._send(200, {"ok": True, "event": got["event"],
                                    "view": f"{ODOO}/calendar/view/{got['token']}?partner_id={got['partner']}"})
        if p.get("_odoo_booked"):                          # Odoo booking page confirmation (odoo_booking_lead above)
            if self.headers.get("Origin", "") not in CORS_ORIGINS:
                return self._send(403, {"ok": False, "error": "origin"})
            bip = (self.headers.get("X-Forwarded-For") or self.client_address[0] or "").split(",")[0].strip()
            try:
                why = odoo_booking_lead(str(p["_odoo_booked"]), p, bip, self.headers.get("User-Agent", ""))
            except Exception as e:
                print("odoo booking lead failed:", repr(e)[:300])
                why = "error"
            return self._send(200, {"ok": True, "lead": why})
        tag = form_tag(str(p.get("source", "")), str(p.get("page", "")))
        # owner rule (3 Nov 2026): email AND mobile number are the priority - every form needs both, typed right
        bad = contact_problem(p, lenient=tag in NO_CAPTCHA_FORMS)
        if bad:
            print("refused contact:", bad, "missing or mistyped", str(p.get("source", ""))[:40])
            return self._send(400, {"ok": False, "error": "contact", "field": bad})
        # owner rules: company name required (3 Nov 2026); a real name and company, never half-filled (8 Nov 2026).
        # A booking is not refused (Odoo's own opportunity still gets the form details) but files no lead of its own.
        miss = details_problem(p)
        if miss and tag not in NO_CAPTCHA_FORMS:
            print("refused incomplete:", miss, str(p.get("source", ""))[:40])
            return self._send(400, {"ok": False, "error": miss, "field": miss})
        # owner 24 Nov 2026: a company website is required too and must look like a domain (a booking is never refused)
        if not website_ok(website_of(p)) and tag not in NO_CAPTCHA_FORMS:
            print("refused website:", "missing" if not website_of(p) else "malformed", str(p.get("source", ""))[:40])
            return self._send(400, {"ok": False, "error": "website", "field": "website"})
        ip =(self.headers.get("X-Forwarded-For") or self.client_address[0] or "").split(",")[0].strip()
        if not p.get("_followup"):
            if tag == "Other form":                        # none of our forms sent it: a script; nothing is filed
                print("dropped unknown form from", ip[:64], sorted(p)[:12])
                return self._send(200, {"ok": True})
            why = bot_lead(p)
            if why:                                        # the bot gets the normal answer, nothing is filed
                print("dropped bot lead:", why, ip[:64])
                return self._send(200, {"ok": True})
            booking = tag in NO_CAPTCHA_FORMS and self.headers.get("Origin", "") in CORS_ORIGINS
            lander = tag in TICKET_FORMS and p.get("_tk") and ticket_ok(p.get("_tk"))
            if not booking and not lander and not (turnstile_ok(p.get("_ts", ""), ip) if TS_SECRET and TS_SITE
                                                   else captcha_ok(p.get("_cap", ""), p.get("_cap_a", ""))):
                print("refused captcha:", "turnstile" if TS_SECRET and TS_SITE else "code", "token" if p.get("_ts") else "no token", tag)
                return self._send(400, {"ok": False, "error": "captcha"})
            if not rate_ok(ip):
                print("rate limited", ip[:64])
                return self._send(429, {"ok": False, "error": "rate"})
        if not KEY:
            return self._send(503, {"ok": False, "error": "not configured"})
        if not p.get("_followup"):
            try:
                busy = not flood_ok()
            except Exception as e:                         # Odoo unreachable: make_lead reports it below
                print("flood check failed:", repr(e)[:300])
                busy = False
            if busy:
                print("flood breaker: refused", ip[:64])
                return self._send(429, {"ok": False, "error": "busy"})
        if p.get("_followup"):                             # step 2 of a split submit: the hello@ note, emails, typed name
            try:
                lead = int(p["_followup"])
            except (TypeError, ValueError):
                return self._send(400, {"ok": False, "error": "lead"})
            if not hmac.compare_digest(str(p.get("_sig", "")), sign(lead)):
                return self._send(403, {"ok": False, "error": "sig"})
            name, email, _, _, phone, form, groups, _, _, _, _, spam = parse(p)
            try:
                keep_typed(lead, name, phone)
                follow_up(lead, form, groups, spam)
            except Exception as e:
                print("odoo follow-up failed:", repr(e)[:500])
                return self._send(502, {"ok": False, "error": "crm"})
            self._send(200, {"ok": True})
            # 13 Nov 2026: site forms submit split, so step 1 returns before capi_lead; the server Lead goes here instead
            # (once per lead, after the CRM accepted it; spam-flagged leads are not reported to Meta).
            if not spam:
                fip = (self.headers.get("X-Forwarded-For") or self.client_address[0] or "").split(",")[0].strip()
                capi_lead(p, clean(email or "", 200), clean(phone or "", 60), fip, self.headers.get("User-Agent", ""))
            return
        try:
            lead, after = make_lead(p)
        except Exception as e:                             # the visitor is shown sales@technext.asia to email instead
            print("odoo lead failed:", repr(e)[:500])
            return self._send(502, {"ok": False, "error": "crm"})
        if lead and p.get("_split"):
            # Vercel only sends the reply once this function returns, so the note and emails (several seconds)
            # would keep the visitor on "Sending...". site.js sends them as a second request instead.
            return self._send(200, {"ok": True, "lead": lead, "f": sign(lead)})
        self._send(200, {"ok": True, "lead": lead})        # the lead is saved: thank the visitor now
        ip = (self.headers.get("X-Forwarded-For") or self.client_address[0] or "").split(",")[0].strip()
        capi_lead(p, clean(p.get("email", ""), 200), clean(p.get("phone", ""), 60), ip, self.headers.get("User-Agent", ""))
        try:
            after()
        except Exception as e:                             # the lead exists; only the note / emails are missing
            print("odoo follow-up failed:", repr(e)[:500])

    def do_GET(self):
        q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        on = bool(TS_SECRET and TS_SITE)
        if "guard" in q:
            # capi (23 Nov 2026): whether the server-side Meta Lead is switched on (META_CAPI_TOKEN set) - a yes/no only
            return self._send(200, {"ok": True, "turnstile": TS_SITE if on else "", "capi": bool(CAPI_TOKEN)})
        if "tscheck" in q and on:
            return self._send(200, {"ok": turnstile_ok(q["tscheck"][0])})
        if "captcha" in q:
            return self._send(200, captcha())
        if "ticket" in q:
            return self._send(200, ticket())
        if "diag" in q:                                    # site.js tnDiag: why a send stopped in the browser (no lead data)
            print("form diag:", q["diag"][0][:60], "| form", q.get("f", [""])[0][:30], "| page", q.get("p", [""])[0][:60])
            return self._send(200, {"ok": True})
        self._send(405, {"ok": False})
