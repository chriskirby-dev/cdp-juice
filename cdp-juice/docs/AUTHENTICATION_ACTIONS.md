# Email and Authentication Actions

This document covers the email monitoring and authentication actions for handling verification workflows.

## Overview

Three specialized actions for handling modern authentication workflows:

1. **Email Wait Action** - Base class for monitoring IMAP inbox and processing emails
2. **SMS Verification Action** - Automatically extract SMS codes from forwarded emails
3. **2FA Authentication Action** - Generate and use TOTP 2FA codes

## Installation

Install required npm packages:

```bash
cd cdp-automation
npm install imap speakeasy qrcode
```

## Email Wait Action

Base class for waiting for emails via IMAP. Can be used directly or extended for custom email processing.

### Configuration

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| imapHost | text | imap.gmail.com | IMAP server hostname |
| imapPort | number | 993 | IMAP port (typically 993 for TLS) |
| email | text | *required* | Email address |
| password | password | *required* | Password or app-specific password |
| subjectRegex | text | - | Filter emails by subject (regex) |
| fromRegex | text | - | Filter emails by sender (regex) |
| bodyRegex | text | - | Filter emails by body content (regex) |
| timeout | number | 300 | Maximum wait time in seconds |
| pollInterval | number | 5 | Check interval in seconds |
| markAsRead | boolean | true | Mark email as read after processing |
| storeBody | text | - | Store email body in data object with this key |

### Gmail Setup

For Gmail, you'll need to use an App Password:

1. Enable 2-Step Verification in your Google Account
2. Go to https://myaccount.google.com/apppasswords
3. Generate an app password for "Mail"
4. Use this 16-character password in the action

### Example Workflow

```json
{
  "action": "email-wait",
  "params": {
    "imapHost": "imap.gmail.com",
    "imapPort": 993,
    "email": "your-email@gmail.com",
    "password": "your-app-password",
    "subjectRegex": "Order Confirmation",
    "fromRegex": "noreply@example.com",
    "timeout": 120,
    "pollInterval": 5,
    "storeBody": "orderEmail"
  }
}
```

### How It Works

1. Connects to IMAP server using provided credentials
2. Opens INBOX and searches for UNSEEN emails
3. Fetches and parses email headers and body
4. Tests each email against provided regex filters
5. Processes matching email (stores body, marks as read)
6. Continues polling until match found or timeout reached

### Extending for Custom Processing

```javascript
import EmailWaitAction from './emailWaitAction.js';

class CustomEmailAction extends EmailWaitAction {
    async processEmail(email, context) {
        // Custom processing logic
        const data = extractSomething(email.body);
        
        // Store in workflow data
        if (context.data) {
            context.data.extractedData = data;
        }
        
        return { success: true, data };
    }
}
```

## SMS Verification Action

Specialized action for extracting verification codes from SMS messages forwarded to email.

### Configuration

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| imapHost | text | imap.gmail.com | IMAP server hostname |
| imapPort | number | 993 | IMAP port |
| email | text | *required* | Email address |
| password | password | *required* | Password or app password |
| smsFromRegex | text | .* | Filter by SMS gateway sender |
| codePattern | text | \\b\\d{4,8}\\b | Regex to extract code |
| targetInput | selector | *required* | Input field to fill with code |
| autoSubmit | boolean | false | Auto-click submit after filling |
| submitDelay | number | 500 | Delay before submit (ms) |
| timeout | number | 300 | Maximum wait time (seconds) |
| pollInterval | number | 5 | Check interval (seconds) |
| storeCode | text | - | Store code in data object |

### SMS-to-Email Setup

#### Option 1: Carrier Email Gateway

Most carriers provide email gateways for SMS forwarding:

- **AT&T**: number@txt.att.net
- **Verizon**: number@vtext.com
- **T-Mobile**: number@tmomail.net
- **Sprint**: number@messaging.sprintpcs.com

Forward SMS messages to your email, then use `smsFromRegex` to filter.

#### Option 2: Google Voice

1. Set up Google Voice number
2. Enable email notifications for texts
3. Forward to your automation email
4. Use regex to filter: `smsFromRegex: "txt\\.voice\\.google\\.com"`

#### Option 3: IFTTT/Zapier

1. Create automation: "New SMS → Send Email"
2. Configure sender format
3. Use consistent format for filtering

### Code Extraction Patterns

The action tries multiple patterns automatically:

1. Custom `codePattern` (if provided)
2. "code: 123456" style patterns
3. "verification code 123456" patterns
4. Common 6-digit codes
5. 4-digit and 8-digit codes
6. Any sequence of 4-8 digits

### Example Workflow

```json
{
  "action": "sms-verification",
  "params": {
    "email": "automation@gmail.com",
    "password": "app-password",
    "smsFromRegex": "txt\\.voice\\.google\\.com",
    "codePattern": "\\b\\d{6}\\b",
    "targetInput": {
      "selector": "input[name='verification_code']"
    },
    "autoSubmit": true,
    "submitDelay": 1000,
    "timeout": 300,
    "storeCode": "smsCode"
  }
}
```

### Complete Authentication Flow

```json
[
  {
    "action": "navigate",
    "params": { "url": "https://example.com/login" }
  },
  {
    "action": "type",
    "params": {
      "selector": "input[name='username']",
      "text": "myuser"
    }
  },
  {
    "action": "type",
    "params": {
      "selector": "input[name='password']",
      "text": "mypass"
    }
  },
  {
    "action": "click",
    "params": { "selector": "button[type='submit']" }
  },
  {
    "action": "sms-verification",
    "params": {
      "email": "automation@gmail.com",
      "password": "app-password",
      "targetInput": { "selector": "#verification_code" },
      "autoSubmit": true,
      "timeout": 120
    }
  }
]
```

## 2FA Authentication Action

Generate and use Time-based One-Time Password (TOTP) codes for two-factor authentication.

### Configuration

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| mode | select | generate | 'generate' or 'create-new' |
| secret | text | - | Base32 2FA secret key |
| issuer | text | Service | Service name (for new secrets) |
| account | text | - | Account name/email (for new secrets) |
| targetInput | selector | - | Input field to fill with code |
| autoSubmit | boolean | false | Auto-click submit after filling |
| submitDelay | number | 500 | Delay before submit (ms) |
| storeCode | text | - | Store code in data object |
| storeSecret | text | - | Store secret (for create-new mode) |
| storeQrUrl | text | - | Store QR code data URL |

### Mode: Generate Code

Generate a TOTP code from an existing secret.

**Getting Your Secret:**

1. **From QR Code**: Use a QR decoder to extract the `otpauth://` URL
2. **Manual Entry**: Many services show the Base32 secret during setup
3. **Backup Codes**: Some services provide secrets in backup materials

**Example:**

```json
{
  "action": "2fa-auth",
  "params": {
    "mode": "generate",
    "secret": "JBSWY3DPEHPK3PXP",
    "targetInput": { "selector": "#totp_code" },
    "autoSubmit": true,
    "storeCode": "totpCode"
  }
}
```

### Mode: Create New Secret

Create a new 2FA secret for setting up 2FA on a new account.

**Example:**

```json
{
  "action": "2fa-auth",
  "params": {
    "mode": "create-new",
    "issuer": "GitHub",
    "account": "myuser@email.com",
    "storeSecret": "githubSecret",
    "storeQrUrl": "githubQr"
  }
}
```

**Returns:**

```json
{
  "success": true,
  "secret": "JBSWY3DPEHPK3PXP",
  "otpauthUrl": "otpauth://totp/GitHub:myuser@email.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub",
  "qrDataUrl": "data:image/png;base64,..."
}
```

### Using Stored Secrets

Store secret once, reuse across workflows:

```json
[
  {
    "action": "2fa-auth",
    "params": {
      "mode": "create-new",
      "issuer": "MyService",
      "account": "user@example.com",
      "storeSecret": "myServiceSecret"
    }
  },
  {
    "action": "2fa-auth",
    "params": {
      "mode": "generate",
      "storeSecret": "myServiceSecret",
      "targetInput": { "selector": "#code" },
      "autoSubmit": true
    }
  }
]
```

### Complete 2FA Login Flow

```json
[
  {
    "action": "navigate",
    "params": { "url": "https://service.com/login" }
  },
  {
    "action": "type",
    "params": {
      "selector": "#username",
      "text": "myuser"
    }
  },
  {
    "action": "type",
    "params": {
      "selector": "#password",
      "text": "mypassword"
    }
  },
  {
    "action": "click",
    "params": { "selector": "button[type='submit']" }
  },
  {
    "action": "wait",
    "params": { "duration": 2000 }
  },
  {
    "action": "2fa-auth",
    "params": {
      "mode": "generate",
      "secret": "JBSWY3DPEHPK3PXP",
      "targetInput": { "selector": "#verification_code" },
      "autoSubmit": true,
      "submitDelay": 500
    }
  }
]
```

## Combined Authentication Flow

Example: Login with password, SMS verification, and 2FA backup.

```json
[
  {
    "action": "navigate",
    "params": { "url": "https://secure-service.com/login" }
  },
  {
    "action": "type",
    "params": {
      "selector": "#email",
      "text": "user@example.com"
    }
  },
  {
    "action": "type",
    "params": {
      "selector": "#password",
      "text": "SecurePass123"
    }
  },
  {
    "action": "click",
    "params": { "selector": "button[type='submit']" }
  },
  {
    "action": "wait",
    "params": { "duration": 2000 }
  },
  {
    "action": "sms-verification",
    "params": {
      "email": "automation@gmail.com",
      "password": "gmail-app-password",
      "smsFromRegex": "secure-service",
      "targetInput": { "selector": "#sms_code" },
      "timeout": 120,
      "storeCode": "smsCode"
    }
  },
  {
    "action": "click",
    "params": { "selector": "#verify_sms" }
  },
  {
    "action": "wait",
    "params": { "duration": 1000 }
  },
  {
    "action": "2fa-auth",
    "params": {
      "mode": "generate",
      "secret": "STORED_2FA_SECRET",
      "targetInput": { "selector": "#totp_code" },
      "autoSubmit": true
    }
  }
]
```

## Security Considerations

### Email Credentials

- **Use App Passwords**: Never use your main email password
- **Dedicated Account**: Consider using a separate email for automation
- **Read-Only Access**: If possible, use read-only IMAP credentials
- **Rotate Regularly**: Change app passwords periodically

### 2FA Secrets

- **Secure Storage**: Never commit secrets to version control
- **Environment Variables**: Store secrets in `.env` files
- **Encryption**: Encrypt secrets at rest
- **Access Control**: Limit who can view/edit workflows with secrets

### Best Practices

1. **Use workflow data object** for temporary storage, not hardcoded values
2. **Clear sensitive data** after use
3. **Monitor access logs** for authentication actions
4. **Test in staging** before production use
5. **Implement fallbacks** for authentication failures

## Troubleshooting

### IMAP Connection Issues

**Error: "IMAP module not installed"**
```bash
npm install imap
```

**Error: "Authentication failed"**
- Verify email/password are correct
- Enable "Less secure app access" or use app password
- Check IMAP is enabled in email settings

**Error: "Connection timeout"**
- Verify IMAP host and port
- Check firewall/network settings
- Try different port (993 for TLS, 143 for plain)

### SMS Verification Issues

**No code extracted**
- Check email body contains digits
- Adjust `codePattern` regex
- Enable `storeCode` and check data object
- Verify SMS gateway is forwarding correctly

**Code not filled**
- Verify `targetInput` selector is correct
- Check element is visible and ready
- Increase timeout if page loads slowly

### 2FA Issues

**Error: "Required modules not installed"**
```bash
npm install speakeasy qrcode
```

**Invalid code generated**
- Verify secret is correct Base32 format
- Check system time is synchronized (TOTP is time-based)
- Ensure secret hasn't expired or been reset

**Code expired before submission**
- TOTP codes expire every 30 seconds
- Reduce `submitDelay` parameter
- Consider generating code just before needed

## Example Workflows

See [workflows/](../workflows/) directory:

- `sms-login-flow.json` - Complete SMS verification example
- `2fa-login-flow.json` - TOTP 2FA authentication
- `combined-auth-flow.json` - Multi-factor authentication

## API Reference

### EmailWaitAction

**Methods:**
- `connectImap()` - Establish IMAP connection
- `parseEmail(msg, seqno)` - Parse email content
- `matchesFilters(email)` - Check if email matches filters
- `processEmail(email, context)` - Process matched email (override in subclasses)
- `waitForEmail(context)` - Main polling loop

### SmsVerificationAction

Extends `EmailWaitAction`

**Methods:**
- `extractVerificationCode(text)` - Extract code from text
- `matchesFilters(email)` - Override to check SMS patterns
- `processEmail(email, context)` - Extract code and fill input

### TwoFactorAuthAction

**Methods:**
- `loadModules()` - Dynamic module loading
- `createNewSecret(context)` - Generate new 2FA secret
- `generateCode(context)` - Generate TOTP code from secret

## Future Enhancements

- [ ] Support for IMAP IDLE (instant notifications instead of polling)
- [ ] POP3 protocol support
- [ ] Microsoft Graph API for Office 365
- [ ] OAuth2 authentication for email providers
- [ ] Email attachments parsing
- [ ] HOTP (counter-based) support alongside TOTP
- [ ] Backup code management
- [ ] Biometric simulation (if CDP supports)
- [ ] Phone call verification handling
