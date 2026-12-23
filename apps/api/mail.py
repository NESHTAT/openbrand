import hashlib

import hmac

import os

import smtplib

import ssl

from email.message import EmailMessage

from urllib.parse import urlsplit

def enabled():
    return bool(os.getenv("SMTP_HOST", "").strip())

def code_hash(token_hash, code):
    key = os.getenv("SMTP_CODE_SECRET", "")
    if len(key) < 32:
        raise ValueError("SMTP_CODE_SECRET")
    return hmac.new(key.encode(), f"{token_hash}:{code}".encode(), hashlib.sha256).hexdigest()

def public_origin():
    origin = urlsplit(os.environ["PUBLIC_ORIGIN"])
    if (origin.username or origin.password or not origin.hostname or origin.path not in ("", "/")
        or origin.query or origin.fragment or origin.scheme not in ("http", "https")
        or (origin.scheme == "http" and origin.hostname not in ("localhost", "127.0.0.1", "::1"))):
        raise ValueError("PUBLIC_ORIGIN")
    return f"{origin.scheme}://{origin.netloc}"

def send_message(recipient, subject, body, *, attachment=None):
    mode = os.getenv("SMTP_SECURITY", "starttls")
    if mode not in ("starttls", "tls"):
        raise ValueError("SMTP_SECURITY")
    host = os.environ["SMTP_HOST"]
    port = int(os.getenv("SMTP_PORT") or ("465" if mode == "tls" else "587"))
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = os.environ["SMTP_FROM"]
    message["To"] = recipient
    message.set_content(body)
    if attachment:
        filename, mime, content = attachment
        main, subtype = mime.split("/", 1)
        message.add_attachment(content, maintype=main, subtype=subtype, filename=filename)
    deliver(message, mode, host, port)

def deliver(message,mode,host,port):
    tls = ssl.create_default_context()
    connection = (smtplib.SMTP_SSL(host, port, timeout=8, context=tls) if mode == "tls"
                  else smtplib.SMTP(host, port, timeout=8))
    with connection as relay:
        if mode == "starttls":
            relay.starttls(context=tls)
        if os.getenv("SMTP_USER"):
            relay.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
        relay.send_message(message)
