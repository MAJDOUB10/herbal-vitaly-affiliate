# WhatsApp message drafts — integration note

## Scope

Adds an admin-only message generator to the existing `/admin/whatsapp` component.
It works before the WhatsApp API is connected and with no conversations. It uses
deterministic templates in Egyptian Arabic, French and English, with Western
digits. This feature is not an AI model integration or a campaign sender.

The nine scenarios are order confirmation, preparation, shipment, out for
delivery, delivery issue, delivered order, abandoned cart, promotion and partner
follow-up. Prices, product names, delivery state, tracking URLs, offers and NFSA
permit numbers must come from the operator's verified information. There is no
automatic Shopify/Bosta data synchronization in this change.

## Use

1. Open the admin WhatsApp page and choose a free draft or the selected
   conversation as its destination.
2. Choose the scenario and language, complete the relevant fields, and generate.
3. Edit the preview. Unfilled placeholders and texts longer than 4096 characters
   cannot be copied or inserted through the generator.
4. Copy the text, or explicitly insert it into the selected conversation's reply.
   Replacing an existing reply draft requires an inline confirmation.
5. Sending remains a separate action in the inbox, guarded by the existing
   server authorization, production origin, API configuration and service window.

Free drafts and each conversation's drafts remain separate. They are held only
in the current page's memory and disappear on reload or navigation away. They
are never inserted into `wa_messages`, where affiliates could see them.

## Transport and account status

This change does not connect, migrate, register or disconnect a WhatsApp number,
send a message, create a Meta template, record consent, or change environment
variables/database tables. In particular it preserves the existing Business app
number and chats. The coexistence work in draft PR #42 is separate.

On 15 December 2026, Vercel's metadata showed that the production project had
`HV_WHATSAPP_APP_SECRET` and `HV_WHATSAPP_VERIFY_TOKEN`, but lacked the production
transport settings `HV_WHATSAPP_ACCESS_TOKEN` and
`HV_WHATSAPP_PHONE_NUMBER_ID`. No secret values were retrieved for this work.

Official Meta references for the subsequent connection step:

- https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
- https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages
- https://business.whatsapp.com/policy

Coexistence eligibility and the current Embedded Signup version must be checked
before enabling transport. A draft is neither an approved Meta template nor an
authorization to contact its recipient. The server's existing 24-hour freeform
reply limit is unchanged.

## Conversation safety fixes

- Reject thread responses for an old selection or a superseded request.
- Bind replies, assignments and generated draft insertion to the selected,
  verified conversation ID; stale callbacks cannot act on another contact.
- Preserve reply and generator drafts separately for each recipient.
- Prevent duplicate immediate send/assignment invocations.
- Reuse a send attempt UUID after an ambiguous failure. A duplicate response
  with `FAILED`, `SENDING` or an unknown status cannot clear the draft or claim
  acceptance. Only a confirmed successful response or a duplicate already marked
  `SENT`, `DELIVERED` or `READ` is acknowledged as accepted.
- Scope clipboard completion notices and focus changes to the appropriate draft.

## Validation

Pure generation tests (Node 24):

```bash
node --test tests/hv-whatsapp-drafts.test.mjs
```

Optional React behavior tests require matching `react` and
`react-test-renderer` versions, plus `esbuild` and `lucide-react`. They can be
installed in an isolated test workspace without changing production dependencies:

```bash
npm install --prefix /tmp/hv-whatsapp-validation --no-audit --no-fund --ignore-scripts react@19.2.3 react-test-renderer@19.2.3 esbuild lucide-react@0.564.0
HV_WHATSAPP_TEST_NODE_MODULES=/tmp/hv-whatsapp-validation/node_modules node scripts/verify-whatsapp-inbox.mjs
```

The behavior helper performs no installation. It bundles into a temporary
directory and removes the bundle afterward. All API and clipboard responses are
mocked. The suite uses synthetic contacts and never calls the live server.

Validated on 15 December 2026: 14 generation tests, 11 React behavior tests, and
strict TypeScript checking of the changed client components/module. A standalone
Next.js preview of the generator also builds successfully. This is not a claim
that the entire current production CRM has been rebuilt or deployed.

## Deployment constraint — read before release

The GitHub base for this review is
`8848a4ec0bda1e1e6e9e6922238bb36f75e32d2a` (19 November 2026).
The production domain currently serves deployment
`dpl_4N8CTu7p8NseoTdPWWqen5gtKG8H` (12 December 2026), which has newer international
CRM code not present in that Git tree. The original WhatsApp inbox component was
separately verified against the production Source UI before editing.

Apply only this patch to a complete checkout of the actual production source.
Do not promote the old GitHub tree or the standalone generator preview to the
production domain. A preview experiment confirmed that supplying `deploymentId`
and a partial `files` array to the Vercel deployment API replaces the source
file set; it does not safely overlay these files onto the live project.

The changes require no migration or new production dependency. After source
synchronization, run the project's existing build/verification gates, check the
admin/affiliate access boundary, and verify the page in an authenticated admin
session. Keep the current production deployment as the rollback reference.
