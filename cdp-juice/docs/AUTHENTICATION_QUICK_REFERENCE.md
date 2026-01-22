# Authentication Actions Quick Reference

## Installation

```bash
npm install imap speakeasy qrcode
```

## Gmail Setup

1. Enable 2-Step Verification
2. Generate App Password: https://myaccount.google.com/apppasswords
3. Enable IMAP in Gmail settings

## Actions

### email-wait

Wait for email via IMAP.

```json
{
  "action": "email-wait",
  "params": {
    "email": "your-email@gmail.com",
    "password": "app-password",
    "subjectRegex": "Order Confirmation",
    "timeout": 300,
    "storeBody": "emailContent"
  }
}
```

### sms-verification

Extract SMS code from email and auto-fill.

```json
{
  "action": "sms-verification",
  "params": {
    "email": "your-email@gmail.com",
    "password": "app-password",
    "targetInput": { "selector": "#code" },
    "autoSubmit": true,
    "timeout": 120
  }
}
```

**SMS Forwarding Options:**
- Google Voice: `txt\\.voice\\.google\\.com`
- AT&T: `\\d+@txt\\.att\\.net`
- Verizon: `\\d+@vtext\\.com`
- T-Mobile: `\\d+@tmomail\\.net`

### 2fa-auth

Generate TOTP 2FA codes.

```json
{
  "action": "2fa-auth",
  "params": {
    "mode": "generate",
    "secret": "JBSWY3DPEHPK3PXP",
    "targetInput": { "selector": "#totp" },
    "autoSubmit": true
  }
}
```

**Create new secret:**

```json
{
  "action": "2fa-auth",
  "params": {
    "mode": "create-new",
    "issuer": "MyService",
    "storeSecret": "mySecret",
    "storeQrUrl": "myQr"
  }
}
```

## Complete Login Example

```json
[
  { "action": "navigate", "params": { "url": "https://example.com/login" } },
  { "action": "type", "params": { "selector": "#email", "text": "user@example.com" } },
  { "action": "type", "params": { "selector": "#password", "text": "password" } },
  { "action": "click", "params": { "selector": "button[type='submit']" } },
  { "action": "wait", "params": { "duration": 2000 } },
  {
    "action": "sms-verification",
    "params": {
      "email": "automation@gmail.com",
      "password": "app-password",
      "targetInput": { "selector": "#sms_code" },
      "autoSubmit": true
    }
  },
  {
    "action": "2fa-auth",
    "params": {
      "secret": "YOUR_SECRET",
      "targetInput": { "selector": "#totp_code" },
      "autoSubmit": true
    }
  }
]
```

## Troubleshooting

| Error | Solution |
|-------|----------|
| IMAP module not installed | `npm install imap` |
| Authentication failed | Use app password, not main password |
| No code extracted | Adjust `codePattern` regex |
| Invalid 2FA code | Check secret, sync system time |
| Connection timeout | Verify IMAP host/port, check firewall |

## Documentation

- **[AUTHENTICATION_ACTIONS.md](AUTHENTICATION_ACTIONS.md)** - Full API reference
- **[AUTHENTICATION_SETUP.md](AUTHENTICATION_SETUP.md)** - Setup guide
- **[AUTHENTICATION_IMPLEMENTATION.md](AUTHENTICATION_IMPLEMENTATION.md)** - Technical details

## Security

✓ Use app passwords  
✓ Dedicated automation account  
✓ Store secrets in environment variables  
✓ Never commit credentials  
✓ Rotate credentials regularly
